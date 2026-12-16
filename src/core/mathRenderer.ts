import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';

const MAX_CACHE = 250;

/**
 * Offline MathJax TeX-to-SVG renderer for live math hover previews inside VS Code.
 */
export class MathRenderer {
  private adaptor: ReturnType<typeof liteAdaptor>;
  private htmlDoc: ReturnType<typeof mathjax.document>;
  private cache = new Map<string, string>();

  constructor() {
    this.adaptor = liteAdaptor();
    RegisterHTMLHandler(this.adaptor);
    const tex = new TeX({ packages: AllPackages });
    const svg = new SVG({ fontCache: 'none' });
    this.htmlDoc = mathjax.document('', { InputJax: tex, OutputJax: svg });
  }

  public renderToDataUri(texSource: string, display: boolean, isDarkTheme: boolean): string | null {
    const cleaned = texSource.trim();
    if (!cleaned || cleaned.length > 2000) return null;

    const cacheKey = `${display ? 'D' : 'I'}|${isDarkTheme ? 'dark' : 'light'}|${cleaned}`;
    const hit = this.cache.get(cacheKey);
    if (hit) return hit;

    try {
      const node = this.htmlDoc.convert(cleaned, { display });
      let svgHtml = this.adaptor.innerHTML(node);
      const color = isDarkTheme ? '#e6edf3' : '#1f2328';

      // Inject explicit color & padding so VS Code markdown hover renders cleanly
      svgHtml = svgHtml.replace(
        '<svg ',
        `<svg style="color:${color};fill:${color};" `
      );

      // Ensure stroke/fill currentColor resolves cleanly inside standalone <img> SVG
      svgHtml = svgHtml.replace(/currentColor/g, color);

      const base64 = Buffer.from(svgHtml, 'utf8').toString('base64');
      const uri = `data:image/svg+xml;base64,${base64}`;

      if (this.cache.size >= MAX_CACHE) {
        const firstKey = this.cache.keys().next().value;
        if (firstKey !== undefined) this.cache.delete(firstKey);
      }
      this.cache.set(cacheKey, uri);
      return uri;
    } catch {
      return null;
    }
  }
}
