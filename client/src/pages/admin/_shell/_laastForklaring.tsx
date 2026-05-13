export function LaastForklaring({
  forfatter,
  testid,
}: {
  forfatter: string;
  testid: string;
}) {
  return (
    <div
      className="flex items-center gap-1 text-[11px] text-slate-400"
      title={`Skrevet av ${forfatter}. Bare forfatteren eller en admin kan redigere eller slette dette.`}
      data-testid={testid}
    >
      <span aria-hidden>!</span>
      <span>{"Låst — skrevet av"} {forfatter}</span>
    </div>
  );
}
