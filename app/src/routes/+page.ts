// The public landing page. In the web build it is plain HTML at build time,
// so it shows without waiting for the app's JavaScript. The native build
// keeps it client-rendered: there index.html is the fallback for every
// route (docs/public-site.md).
export const ssr = __PRERENDER_HOME__;
export const prerender = __PRERENDER_HOME__;
