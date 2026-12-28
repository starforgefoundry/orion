import { describe, expect, it, vi } from 'vitest';
import { jobBefore, QueueDrag } from './queue-drag.svelte';

const ORDER = ['a', 'b', 'c', 'd'];
const press = (key: string) => ({ key, preventDefault: vi.fn() }) as unknown as KeyboardEvent;

describe(jobBefore.name, () => {
  it.each([
    ['d', 'a', null],
    ['d', 'b', 'a'],
    ['a', 'c', 'c'],
  ])('moves %s to the place of %s after %s', (jobId, targetId, expected) => {
    expect(jobBefore(ORDER, jobId, targetId)).toBe(expected);
  });
});

describe(QueueDrag.name, () => {
  function dragWith(shown = ORDER) {
    const move = vi.fn().mockResolvedValue(undefined);
    return {
      move,
      drag: new QueueDrag(
        () => ORDER,
        () => shown,
        move,
      ),
    };
  }

  it('moves a plate with the keyboard past the rows that a filter hides', () => {
    const { drag, move } = dragWith(['a', 'd']);

    drag.toggle('a');
    drag.key(press('ArrowDown'));
    expect(drag.announcement).toBe('Position 4 of 4');
    drag.toggle('a');

    expect(move).toHaveBeenCalledWith('a', 'd');
    expect(drag.keyboardId).toBeNull();
  });

  it('moves nothing after Escape', () => {
    const { drag, move } = dragWith();

    drag.toggle('a');
    drag.key(press('End'));
    drag.key(press('Escape'));

    expect(drag.keyboardId).toBeNull();
    expect(move).not.toHaveBeenCalled();
  });
});
