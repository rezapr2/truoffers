import * as cheerio from 'cheerio';
import { javascriptLiteralAt, tanstackRouterData } from '../../../../src/scraper/extraction/embedded-data';

describe('data a page carries as a JavaScript literal', () => {
  it('reads the kinds of value a serialiser writes', () => {
    expect(javascriptLiteralAt('{a:1,"b-c":-1.5,d:.5,e:1e21,f:!0,g:!1,h:null,i:void 0,j:[],k:{},2:"two",l:new Date("2026-01-01T00:00:00.000Z")}')).toEqual({
      a: 1, 'b-c': -1.5, d: 0.5, e: 1e21, f: true, g: false, h: null, i: undefined, j: [], k: {}, 2: 'two', l: '2026-01-01T00:00:00.000Z',
    });
  });

  it('decodes escapes in strings, and only those', () => {
    expect(javascriptLiteralAt(String.raw`["12\" Pizza","\x3Cb>","a\nb","back\\x3Cslash","caf\u00e9 £5 🍕"]`)).toEqual(['12" Pizza', '<b>', 'a\nb', 'back\\x3Cslash', 'café £5 🍕']);
  });

  it('follows the numbers given to repeated values, even inside themselves', () => {
    const value = javascriptLiteralAt('$R[0]={shop:$R[1]={name:"Ember"},shops:$R[2]=[$R[1]],self:$R[0],unknown:$R[9]}') as Record<string, any>;
    expect(value.shops[0]).toBe(value.shop);
    expect(value.self).toBe(value);
    expect(value.unknown).toBeUndefined();
  });

  it('stops at the first thing that isn’t data, keeps what came before it, and runs nothing', () => {
    const globals = globalThis as { ran?: boolean };
    expect(javascriptLiteralAt('{a:{b:[1,2]},c:(()=>{globalThis.ran=true})(),d:3}')).toEqual({ a: { b: [1, 2] } });
    expect(javascriptLiteralAt('{a:1,b:alert(1)}')).toEqual({ a: 1 });
    expect(javascriptLiteralAt('{a:[1,2')).toEqual({ a: [1, 2] });
    expect(javascriptLiteralAt('{a:"never closed')).toEqual({});
    expect(javascriptLiteralAt('')).toBeUndefined();
    expect(globals.ran).toBeUndefined();
  });

  it('doesn’t let the data change how objects behave, or nest without end', () => {
    const value = javascriptLiteralAt('{"__proto__":{polluted:!0},a:1}') as Record<string, unknown>;
    expect(value).toEqual({ a: 1 });
    expect(value.polluted).toBeUndefined();
    expect(() => javascriptLiteralAt('['.repeat(100_000))).not.toThrow();
  });

  it('finds the page data of a TanStack Start app, and nothing on other pages', () => {
    const page = (script: string) => cheerio.load(`<html><body><script>self.x=1</script><script data-tsr-stream-part="">${script}</script></body></html>`);
    expect(tanstackRouterData(page('$_TSR.router=($R=>$R[0]={matches:$R[1]=[]})($R["tsr"])'))).toEqual({ matches: [] });
    expect(tanstackRouterData(page('window.router={matches:[]}'))).toBeUndefined();
  });
});
