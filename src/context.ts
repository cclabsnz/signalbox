import { validateContext, type ClientContext } from "./engine";

export function initContextLoader(
  zone: HTMLElement,
  input: HTMLInputElement,
  onLoad: (ctx: ClientContext) => void,
  onError: (msg: string) => void,
  onClear: () => void
) {
  const read = (file: File) => {
    if (!/\.json$/i.test(file.name)) {
      onError("Context files are .json");
      return;
    }
    const r = new FileReader();
    r.onload = () => {
      try {
        onLoad(validateContext(JSON.parse(String(r.result))));
      } catch (e) {
        onError(e instanceof Error ? e.message : "Could not parse context file");
      }
    };
    r.onerror = () => onError("Could not read file");
    r.readAsText(file);
  };

  zone.addEventListener("dragover", (e) => {
    e.preventDefault();
    zone.classList.add("drag");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("drag"));
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    zone.classList.remove("drag");
    const f = e.dataTransfer?.files?.[0];
    if (f) read(f);
  });
  zone.addEventListener("click", () => input.click());
  zone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); }
  });
  input.addEventListener("change", () => {
    const f = input.files?.[0];
    if (f) read(f);
    input.value = "";
  });

  return { clear: onClear };
}
