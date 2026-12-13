// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { catalog } from '../../core/catalog.ts';
import { createI18n, I18nContext } from '../../core/i18n.ts';
import { CodeInput } from './CodeInput.tsx';

afterEach(cleanup);

function setup() {
  const complete = vi.fn();
  function Harness() {
    const [code, setCode] = useState('');
    return (
      <I18nContext.Provider value={createI18n(catalog, 'en', () => undefined)}>
        <CodeInput value={code} onChange={setCode} onComplete={complete} />
        <output>{code}</output>
      </I18nContext.Provider>
    );
  }
  render(<Harness />);
  const boxes = Array.from({ length: 6 }, (_, i) => screen.getByLabelText(`Digit ${String(i + 1)} of 6`) as HTMLInputElement);
  const box = (i: number) => {
    const found = boxes[i];
    if (!found) throw new Error(`No box ${String(i)}`);
    return found;
  };
  return { boxes, box, complete, code: () => document.querySelector('output')?.textContent };
}

function paste(box: HTMLInputElement, text: string) {
  const event = createEvent.paste(box, { clipboardData: { getData: () => text } });
  fireEvent(box, event);
}

describe('FR-AUTH-001: entering the emailed code', () => {
  it('has six boxes, starts in the first and moves on with each digit', () => {
    const { boxes, box, code } = setup();
    expect(document.activeElement).toBe(boxes[0]);
    fireEvent.change(box(0), { target: { value: '4' } });
    expect(document.activeElement).toBe(boxes[1]);
    fireEvent.change(box(1), { target: { value: '2' } });
    expect(code()).toBe('42');
    expect(document.activeElement).toBe(boxes[2]);
  });

  it('submits by itself once all six digits are there', () => {
    const { box, complete } = setup();
    '123456'.split('').forEach((digit, i) => fireEvent.change(box(i), { target: { value: digit } }));
    expect(complete).toHaveBeenCalledExactlyOnceWith('123456');
  });

  it('fills all boxes from a code pasted into the first, and submits', () => {
    const { boxes, box, complete, code } = setup();
    paste(box(0), ' 987 654 ');
    expect(boxes.map((b) => b.value)).toEqual(['9', '8', '7', '6', '5', '4']);
    expect(code()).toBe('987654');
    expect(complete).toHaveBeenCalledWith('987654');
  });

  it('takes a whole code autofilled into the first box (iPhone keyboard suggestion)', () => {
    const { box, complete } = setup();
    fireEvent.change(box(0), { target: { value: '246810' } });
    expect(complete).toHaveBeenCalledWith('246810');
  });

  it('ignores letters, and goes back with Backspace', () => {
    const { boxes, box, code } = setup();
    fireEvent.change(box(0), { target: { value: 'a' } });
    expect(code()).toBe('');
    fireEvent.change(box(0), { target: { value: '1' } });
    fireEvent.change(box(1), { target: { value: '2' } });
    fireEvent.keyDown(box(2), { key: 'Backspace' });
    expect(code()).toBe('1');
    expect(document.activeElement).toBe(boxes[1]);
  });

  it('fills boxes in order: a later empty box sends the cursor to the first empty one', () => {
    const { boxes, box } = setup();
    fireEvent.change(box(0), { target: { value: '1' } });
    box(4).focus();
    expect(document.activeElement).toBe(boxes[1]);
  });
});
