/** A few choices side by side. The highlight slides to the chosen one. */
export default function Segments<T extends string>({ label, options, value, set }: { label: string; options: readonly (readonly [T, string])[]; value: T; set: (v: T) => void }) {
  const at = options.findIndex(([key]) => key === value);
  return (
    <div className="segments" role="group" aria-label={label}>
      <i aria-hidden="true" style={{ width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${at * 100}%)` }} />
      {options.map(([key, text]) => <button key={key} type="button" aria-pressed={key === value} onClick={() => set(key)}>{text}</button>)}
    </div>
  );
}
