import type {
  AutoplateJob,
  PrintFilamentProduct,
  PrintMaterial,
  PrintRequest,
  PrintRequestComment,
  PrintRequestCommentFile,
  PrintRequestFile,
} from '$lib/server/db/schema';
import { DateTime } from 'luxon';
import { newId } from './id';

export function printRequest(overrides: Partial<PrintRequest> = {}): PrintRequest {
  return {
    id: newId(),
    submissionDate: DateTime.now(),
    completionDate: null,
    email: 'customer@example.com',
    customerName: 'Test Customer',
    projectName: 'Test Project',
    status: 'in_queue',
    isQuote: false,
    material: newId(),
    specialRequests: '',
    billingCode: null,
    paymentId: null,
    buildplateCount: 1,
    materialCost: 0,
    additionalFee: 0,
    holdForPayment: true,
    ...overrides,
  };
}

export function printRequestFile(overrides: Partial<PrintRequestFile> = {}): PrintRequestFile {
  return {
    id: newId(),
    printRequestId: newId(),
    fileName: 'part.stl',
    fileUrl: 'print-files/part.stl',
    quantity: 1,
    materialId: null,
    ...overrides,
  };
}

export function autoplateJob(overrides: Partial<AutoplateJob> = {}): AutoplateJob {
  return {
    printRequestId: newId(),
    status: 'working',
    stage: 'plating',
    startedDate: DateTime.now(),
    jobId: null,
    notifyStaff: false,
    summary: '',
    projects: [],
    ...overrides,
  };
}

export function printRequestComment(
  overrides: Partial<PrintRequestComment> = {},
): PrintRequestComment {
  return {
    id: newId(),
    printRequestId: newId(),
    authorEmail: 'staff@example.com',
    body: 'Looks good',
    createdDate: DateTime.now(),
    ...overrides,
  };
}

export function printRequestCommentFile(
  overrides: Partial<PrintRequestCommentFile> = {},
): PrintRequestCommentFile {
  return {
    id: newId(),
    commentId: newId(),
    fileName: 'photo.jpg',
    fileUrl: 'comment-files/photo.jpg',
    ...overrides,
  };
}

export function printMaterial(overrides: Partial<PrintMaterial> = {}): PrintMaterial {
  return {
    id: newId(),
    available: true,
    archived: false,
    tagId: null,
    filamentId: 'GFA00',
    vendor: 'Bambu Lab',
    materialType: 'PLA Basic',
    colorName: 'Black',
    colorHex: '#000000',
    productId: newId(),
    ...overrides,
  };
}

export function printFilamentProduct(
  overrides: Partial<PrintFilamentProduct> = {},
): PrintFilamentProduct {
  const id = newId();
  return {
    id,
    vendor: 'Bambu Lab',
    materialType: `PLA ${id}`,
    baseType: 'PLA',
    archived: false,
    ...overrides,
  };
}
