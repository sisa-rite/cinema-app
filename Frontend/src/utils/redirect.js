// Only internal paths, so ?redirect= cannot send anyone to another site.
export function safeRedirect(path) {
  if (!path?.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return null;
  return path;
}

// Keeps ?redirect= when switching between the log in and sign up pages.
export function withRedirect(path, redirect) {
  const target = safeRedirect(redirect);
  return target ? `${path}?${new URLSearchParams({ redirect: target })}` : path;
}
