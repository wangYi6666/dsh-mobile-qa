import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { redactSensitive } from '../src/privacy.js';
import { diffPng, normalizeWxmlStructure } from '../src/visual.js';

function solid(width: number, height: number, rgba: [number, number, number, number]): Buffer {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = rgba[0];
    png.data[i + 1] = rgba[1];
    png.data[i + 2] = rgba[2];
    png.data[i + 3] = rgba[3];
  }
  return PNG.sync.write(png);
}

describe('visual helpers', () => {
  it('normalizes WXML structure ignoring dynamic text and values', () => {
    const a = '<view class="page"><text class="name">{{userName}}</text><view wx:if="{{loading}}">加载中</view></view>';
    const b = '<view class="page">\n  <text class="name">{{other}}</text>\n  <view wx:if="{{loading}}">另一段</view>\n</view>';
    expect(normalizeWxmlStructure(a)).toBe(normalizeWxmlStructure(b));
    expect(normalizeWxmlStructure(a)).not.toBe(
      normalizeWxmlStructure('<view class="page"><text class="name">{{userName}}</text></view>'),
    );
  });

  it('diffs PNG screenshots by pixel ratio', () => {
    const red = solid(2, 2, [255, 0, 0, 255]);
    const red2 = solid(2, 2, [255, 0, 0, 255]);
    const blue = solid(2, 2, [0, 0, 255, 255]);
    expect(diffPng(red, red2).ratio).toBe(0);
    const diff = diffPng(red, blue);
    expect(diff.ratio).toBe(1);
    expect(diff.diff).toBeTruthy();
    expect(diffPng(red, solid(3, 3, [0, 0, 0, 255])).sizeMismatch).toBe(true);
  });
});

describe('privacy redaction', () => {
  it('masks sensitive keys recursively', () => {
    const input = {
      name: '张三',
      phone: '13800000000',
      nested: { idNo: '110101199001011234', note: 'keep' },
      list: [{ token: 'abc' }],
      loading: false,
    };
    const out = redactSensitive(input);
    expect(out.name).toBe('***');
    expect(out.phone).toBe('***');
    expect(out.nested.idNo).toBe('***');
    expect(out.nested.note).toBe('keep');
    expect(out.list[0]?.token).toBe('***');
    expect(out.loading).toBe(false);
  });
});
