/** A question and its answer the way shadcn's accordion has them: each part shows what it is given somewhere inside itself. */
export function FoldTrigger({ children, open, ...props }) {
  return (
    <h3>
      <button type="button" className="fold-key" aria-expanded={open} {...props}>
        {children}
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" stroke="currentColor" fill="none" /></svg>
      </button>
    </h3>
  );
}
export function FoldContent({ children, open, ...props }) {
  return <div className="fold" hidden={!open} {...props}>{open && <div>{children}</div>}</div>;
}
