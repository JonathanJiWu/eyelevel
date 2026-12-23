import { ScrollViewStyleReset, useServerDocumentContext } from "expo-router/html";
import { Children, isValidElement, type PropsWithChildren, type ReactNode } from "react";
import { SITE_DESCRIPTION, SITE_NAME } from "@/src/lib/pageMetadata";

/**
 * Web-only HTML shell used for static rendering. The inline style keeps the
 * page dark (or light, following the OS) before JavaScript loads, avoiding a
 * white flash.
 */
export default function Root({ children }: PropsWithChildren) {
  // Expo Router passes the bundle's scripts, styles and metadata through this
  // context; they must be rendered for the page to load.
  const { htmlAttributes, bodyAttributes, headNodes, bodyNodes } = useServerDocumentContext();
  // A page's own title and description (its generateMetadata, in headNodes)
  // replace the site's, so there's one of each: a link preview would show the
  // first (src/lib/pageMetadata.ts).
  const own = ownMetadata(headNodes);
  return (
    <html lang="en" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        {own.description ? null : <meta name="description" content={SITE_DESCRIPTION} />}
        <meta name="theme-color" content="#0E0D0B" />
        {/* The icon for the website on an iPhone's home screen (public/apple-touch-icon.png, from scripts/make-icons.js). */}
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        {/* The browser tab's icon: the artist's 16, 32 and 48 px drawings (public/favicon.ico, from scripts/make-icons.js). */}
        <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />
        {own.title ? null : <title>{SITE_NAME}</title>}
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: baseStyles }} />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}

/** Whether the page's own metadata has a title, and a description. */
function ownMetadata(headNodes: ReactNode) {
  const tags = Children.toArray(headNodes).filter(isValidElement<{ name?: unknown }>);
  return {
    title: tags.some((tag) => tag.type === "title"),
    description: tags.some((tag) => tag.type === "meta" && tag.props.name === "description"),
  };
}

// Film grain: a small tile of fractal noise over everything, click-through.
const GRAIN =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>";

const baseStyles = `
html, body { background-color: #0E0D0B; color: #E6DED0; }
@media (prefers-color-scheme: light) {
  html, body { background-color: #F2ECE1; color: #2A2621; }
}
* { -webkit-tap-highlight-color: transparent; }
a[data-hover-underline]:hover, a[data-hover-underline]:focus-visible { text-decoration-line: underline !important; }
::selection { background: rgba(227,165,60,0.35); }
html { scrollbar-color: rgba(140,128,112,0.45) transparent; }
body::after {
  content: "";
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 2147483647;
  opacity: 0.05;
  background-image: url("${GRAIN}");
}
`;
