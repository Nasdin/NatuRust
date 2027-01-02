// Pages caches individual resources. Keep all local data on the same build
// as the entry module. Do not add a suffix to user files or external URLs.
export function asset(path) {
  if (!path.startsWith("./")) return path;
  const entry = document.querySelector('script[type="module"][src]');
  return path + (entry ? new URL(entry.src).search : "");
}
