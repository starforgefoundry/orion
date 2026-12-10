import { env } from '$env/dynamic/private';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { signGoogleJwt } from '$lib/server/utils/google-auth';
import { DateTime, Duration } from 'luxon';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const SCOPE = 'https://www.googleapis.com/auth/calendar';
/** Google accepts signed assertions that live up to an hour. */
const ASSERTION_LIFETIME = Duration.fromObject({ hours: 1 });
/** Fetch a new token a little early so one never expires mid-request. */
const TOKEN_REFRESH_MARGIN = Duration.fromObject({ seconds: 30 });

export interface GoogleCalendarEventInput {
  summary: string;
  description: string;
  startDateTime: string; // ISO 8601 with offset
  endDateTime: string;
  timeZone: string;
}

const HTTP_NOT_FOUND = 404;
const EVENT_STATUS_CONFIRMED = 'confirmed';

type EventTime = { dateTime: string; timeZone: string } | { date: string };

export type GoogleEventBody = {
  summary: string;
  description?: string;
  start: EventTime;
  end: EventTime;
  /** RRULE and EXDATE lines for an event that repeats. */
  recurrence?: string[];
};

interface TokenCache {
  token: string;
  expiresAt: DateTime;
}

let tokenCache: TokenCache | null = null;

export class GoogleCalendarRepository extends BaseRepository {
  private get serviceAccountEmail(): string {
    const email = env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    if (!email) throw new Error('GOOGLE_SERVICE_ACCOUNT_EMAIL is not configured');
    return email;
  }

  private get privateKeyPem(): string {
    const key = env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
    if (!key) throw new Error('GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY is not configured');
    // Support escaped newlines (common when the key is stored in a single-line env var).
    return key.replace(/\\n/g, '\n');
  }

  isConfigured(): boolean {
    return Boolean(env.GOOGLE_SERVICE_ACCOUNT_EMAIL && env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY);
  }

  private async getAccessToken(): Promise<string> {
    const now = DateTime.now();
    if (tokenCache && tokenCache.expiresAt.minus(TOKEN_REFRESH_MARGIN) > now) {
      return tokenCache.token;
    }

    const claims = {
      iss: this.serviceAccountEmail,
      scope: SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: now.toUnixInteger(),
      exp: now.plus(ASSERTION_LIFETIME).toUnixInteger(),
    };

    const jwt = signGoogleJwt(claims, this.privateKeyPem);

    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Google token exchange failed (${res.status}): ${text}`);
    }

    const body = (await res.json()) as { access_token: string; expires_in: number };
    tokenCache = {
      token: body.access_token,
      expiresAt: now.plus({ seconds: body.expires_in }),
    };
    return body.access_token;
  }

  private async apiRequest(path: string, init: RequestInit = {}): Promise<Response> {
    const token = await this.getAccessToken();
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(`${GOOGLE_CALENDAR_API}${path}`, { ...init, headers });
    return res;
  }

  async createCalendar(summary: string, description: string): Promise<string> {
    const res = await this.apiRequest('/calendars', {
      method: 'POST',
      body: JSON.stringify({ summary, description, timeZone: 'America/Chicago' }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Failed to create calendar (${res.status}): ${text}`);
    }

    const body = (await res.json()) as { id: string };

    // Share read-only with anyone who has the link so teachers can add it to any
    // Google account via the `cid=` invite link.
    await this.makeCalendarPublic(body.id);

    return body.id;
  }

  private async makeCalendarPublic(calendarId: string): Promise<void> {
    const res = await this.apiRequest(`/calendars/${encodeURIComponent(calendarId)}/acl`, {
      method: 'POST',
      body: JSON.stringify({
        role: 'reader',
        scope: { type: 'default' },
      }),
    });
    if (!res.ok && res.status !== 409) {
      const text = await res.text();
      throw new Error(`Failed to publish calendar (${res.status}): ${text}`);
    }
  }

  async renameCalendar(calendarId: string, summary: string): Promise<void> {
    const res = await this.apiRequest(`/calendars/${encodeURIComponent(calendarId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ summary }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Failed to rename calendar (${res.status}): ${text}`);
    }
  }

  /**
   * Writes the event with an id that Orion chooses, so Orion never stores Google's ids. An update
   * also restores an event deleted before, because Google keeps deleted events as canceled.
   */
  async putEvent(calendarId: string, eventId: string, event: GoogleEventBody): Promise<void> {
    const path = `/calendars/${encodeURIComponent(calendarId)}/events`;
    const body = JSON.stringify({ ...event, status: EVENT_STATUS_CONFIRMED });
    const updated = await this.apiRequest(`${path}/${encodeURIComponent(eventId)}`, {
      method: 'PUT',
      body,
    });
    if (updated.ok) return;
    if (updated.status !== HTTP_NOT_FOUND) {
      throw new Error(`Failed to update event (${updated.status}): ${await updated.text()}`);
    }
    const created = await this.apiRequest(path, {
      method: 'POST',
      body: JSON.stringify({ ...event, id: eventId }),
    });
    if (!created.ok) {
      throw new Error(`Failed to create event (${created.status}): ${await created.text()}`);
    }
  }

  async createEvent(calendarId: string, event: GoogleCalendarEventInput): Promise<string> {
    const res = await this.apiRequest(`/calendars/${encodeURIComponent(calendarId)}/events`, {
      method: 'POST',
      body: JSON.stringify({
        summary: event.summary,
        description: event.description,
        start: { dateTime: event.startDateTime, timeZone: event.timeZone },
        end: { dateTime: event.endDateTime, timeZone: event.timeZone },
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Failed to create event (${res.status}): ${text}`);
    }

    const body = (await res.json()) as { id: string };
    return body.id;
  }

  async updateEvent(
    calendarId: string,
    eventId: string,
    event: GoogleCalendarEventInput,
  ): Promise<void> {
    const res = await this.apiRequest(
      `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          summary: event.summary,
          description: event.description,
          start: { dateTime: event.startDateTime, timeZone: event.timeZone },
          end: { dateTime: event.endDateTime, timeZone: event.timeZone },
        }),
      },
    );

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Failed to update event (${res.status}): ${text}`);
    }
  }

  async deleteEvent(calendarId: string, eventId: string): Promise<void> {
    const res = await this.apiRequest(
      `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
      { method: 'DELETE' },
    );

    // 404/410 mean already gone; treat as success.
    if (!res.ok && res.status !== 404 && res.status !== 410) {
      const text = await res.text();
      throw new Error(`Failed to delete event (${res.status}): ${text}`);
    }
  }

  /**
   * Builds the `cid=`-style "add calendar" URL. Because the calendar is shared
   * publicly read-only, any signed-in Google user who follows the link can add
   * it to their account.
   */
  buildAddCalendarUrl(calendarId: string): string {
    // Google expects the calendar ID to be base64-encoded (no padding) for the
    // cid parameter in the "add by URL" flow.
    const encoded = base64UrlEncodeString(calendarId).replace(/=+$/, '');
    return `https://calendar.google.com/calendar/r?cid=${encoded}`;
  }
}

function base64UrlEncodeString(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_');
}
