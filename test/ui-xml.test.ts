import { describe, expect, it } from 'vitest';
import { filterUsefulNodes, findTextMatches, parseBounds, parseUiNodes } from '../src/ui-xml.js';

const sampleXml = `<hierarchy rotation="0">
  <node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.miui.calculator" content-desc="" clickable="false" enabled="true" bounds="[0,0][1120,2436]">
    <node index="0" text="7" resource-id="com.miui.calculator:id/digit_7" class="android.widget.Button" package="com.miui.calculator" content-desc="Seven" clickable="true" enabled="true" bounds="[90,1300][260,1460]" />
    <node index="1" text="加入购物车" resource-id="shop:cart" class="android.view.View" package="com.tencent.mm" content-desc="" clickable="true" enabled="true" bounds="[700,2100][1040,2260]" />
    <node index="2" text="加入购物车" resource-id="shop:cart-inner" class="android.view.View" package="com.tencent.mm" content-desc="" clickable="false" enabled="true" bounds="[760,2140][980,2220]" />
    <node index="3" text="" resource-id="" class="android.view.View" package="com.tencent.mm" content-desc="返回" clickable="true" enabled="true" bounds="[20,80][120,180]" />
  </node>
</hierarchy>`;

describe('UI hierarchy parsing', () => {
  it('parses bounds and visible elements', () => {
    expect(parseBounds('[90,1300][260,1460]')).toEqual({
      left: 90,
      top: 1300,
      right: 260,
      bottom: 1460,
    });
    expect(parseBounds('[bad]')).toBeNull();

    const nodes = parseUiNodes(sampleXml);
    expect(nodes).toHaveLength(5);
    expect(nodes[1]).toMatchObject({
      text: '7',
      description: 'Seven',
      resourceId: 'com.miui.calculator:id/digit_7',
      clickable: true,
      center: { x: 175, y: 1380 },
    });
  });

  it('finds text matches and prefers clickable, smaller elements', () => {
    const nodes = parseUiNodes(sampleXml);
    const matches = findTextMatches(nodes, '加入购物车');

    expect(matches).toHaveLength(2);
    expect(matches[0]?.node.resourceId).toBe('shop:cart');
    expect(matches[0]?.node.clickable).toBe(true);
    expect(matches[1]?.node.clickable).toBe(false);

    expect(findTextMatches(nodes, '返回', true)).toHaveLength(1);
    expect(findTextMatches(nodes, '不存在')).toEqual([]);
  });

  it('filters useful nodes and applies a limit', () => {
    const nodes = parseUiNodes(sampleXml);
    const useful = filterUsefulNodes(nodes, 2);
    expect(useful.nodes).toHaveLength(2);
    expect(useful.truncated).toBe(true);
    expect(nodes).toHaveLength(5);
  });
});
