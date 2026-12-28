// Stops clickjacking: GitHub Pages can't send X-Frame-Options or a frame-ancestors header, and a
// <meta> Content-Security-Policy ignores frame-ancestors. So when another page shows this site
// inside a frame, hide everything and try to replace the framing page with this one. Loaded first,
// as a plain (blocking) script in <head>, so nothing is ever shown inside the frame.
if (window.top !== window.self) {
  document.documentElement.style.setProperty("display", "none", "important");
  try {
    window.top.location.replace(window.self.location.href);
  } catch {
    // A sandboxed frame can't navigate the top page; the site stays hidden instead.
  }
}
