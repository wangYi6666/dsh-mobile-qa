import { describe, expect, it } from 'vitest';
import { findOcrMatches, normalizeOcrText, type OcrResult } from '../src/ocr.js';

const result: OcrResult = {
  engine: 'windows-ocr',
  language: 'zh-Hans-CN',
  text: '20 ： 44 @ 计 算 换 算 7 × 8 = 56 7 × 8',
  lines: [
    {
      text: '计 算',
      words: [
        { text: '计', x: 425, y: 200, width: 36, height: 37 },
        { text: '算', x: 465, y: 199, width: 36, height: 38 },
      ],
    },
    {
      text: '7 × 8 = 56',
      words: [
        { text: '7', x: 821, y: 397, width: 25, height: 42 },
        { text: '×', x: 854, y: 406, width: 25, height: 24 },
        { text: '8', x: 888, y: 396, width: 28, height: 44 },
        { text: '=', x: 925, y: 410, width: 25, height: 16 },
        { text: '56', x: 976, y: 397, width: 61, height: 43 },
      ],
    },
  ],
};

describe('OCR text matching', () => {
  it('normalizes spaces and case', () => {
    expect(normalizeOcrText(' 7 × 8 = 56 ')).toBe('7×8=56');
    expect(normalizeOcrText('AbC  dE')).toBe('abcde');
  });

  it('matches normalized Chinese words and returns their combined bounds', () => {
    const matches = findOcrMatches(result, '计算');
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      lineIndex: 0,
      bounds: { x: 425, y: 199, width: 76, height: 38 },
      center: { x: 463, y: 218 },
    });
    expect(findOcrMatches(result, '计 算')).toHaveLength(1);
  });

  it('targets the exact OCR word instead of the line center', () => {
    const matches = findOcrMatches(result, '56');
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      lineIndex: 1,
      lineText: '7 × 8 = 56',
      bounds: { x: 976, y: 397, width: 61, height: 43 },
      center: { x: 1007, y: 419 },
    });
  });

  it('supports exact normalized line matching and missing text', () => {
    expect(findOcrMatches(result, '7 × 8 = 56', true)).toHaveLength(1);
    expect(findOcrMatches(result, '7×8', true)).toHaveLength(0);
    expect(findOcrMatches(result, '7×8', false)).toHaveLength(1);
    expect(findOcrMatches(result, '不存在')).toHaveLength(0);
  });
});
