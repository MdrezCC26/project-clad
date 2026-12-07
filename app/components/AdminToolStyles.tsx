import type { ReactNode } from "react";

/* One look for every native control on these screens (same height, border, button styles). */
export const TOOL_CSS = `
.pc-at,.pc-at .pc-at-stack{display:grid;gap:16px;min-width:0}
.pc-at{margin-top:16px}
.pc-at .pc-at-row{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap}
.pc-at .pc-at-grid{display:grid;gap:12px;align-items:end;grid-template-columns:repeat(auto-fit,minmax(180px,1fr))}
.pc-at .pc-at-field{display:grid;gap:4px;align-content:start;min-width:0;max-width:520px}
.pc-at .pc-at-row>.pc-at-field{flex:1 1 220px}
.pc-at .pc-at-field>span{font-weight:600;font-size:13px;line-height:18px}
.pc-at .pc-at-input{box-sizing:border-box;height:36px;width:100%;padding:0 10px;border:1px solid #8a8a8a;border-radius:8px;background:#fff;font:inherit;font-size:14px;color:#303030}
.pc-at .pc-at-input:focus{outline:2px solid #005bd3;outline-offset:1px}
.pc-at .pc-at-input:disabled{background:#f3f3f3;color:#8a8a8a}
.pc-at button{box-sizing:border-box;height:36px;padding:0 14px;border-radius:8px;border:1px solid #c9c9c9;background:#fff;color:#303030;font:inherit;font-size:14px;font-weight:600;cursor:pointer;white-space:nowrap;flex:0 0 auto}
.pc-at button:hover:not(:disabled){background:#f3f3f3}
.pc-at button.pc-at-primary{background:#303030;border-color:#303030;color:#fff}
.pc-at button.pc-at-primary:hover:not(:disabled){background:#1a1a1a}
.pc-at button.pc-at-danger{color:#8e1f0b;border-color:#e0b4ab}
.pc-at button.pc-at-danger:hover:not(:disabled){background:#fee9e8}
.pc-at button.pc-at-small{height:30px;padding:0 10px;font-size:13px}
.pc-at button:disabled{opacity:.45;cursor:not-allowed}
.pc-at .pc-at-check{display:flex;gap:8px;align-items:center}
.pc-at .pc-at-check input{width:16px;height:16px;margin:0}
.pc-at .pc-at-list{display:grid}
.pc-at .pc-at-list>div{display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:10px 0;border-top:1px solid #ebebeb}
.pc-at .pc-at-list>div:last-child{border-bottom:1px solid #ebebeb}
.pc-at .pc-at-list .pc-at-grow{flex:1 1 320px;min-width:0}
.pc-at textarea.pc-at-input{height:auto;padding:8px 10px;line-height:1.45;resize:vertical}
.pc-at .pc-at-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px}
.pc-at .pc-at-muted{color:#616161;font-size:13px}
.pc-at .pc-at-subhead{font-weight:600;font-size:13px;margin:4px 0 0;color:#303030}
.pc-at .pc-at-checks{display:grid;gap:10px}
.pc-at .pc-at-checks label{display:flex;gap:10px;align-items:flex-start}
.pc-at .pc-at-checks input{width:16px;height:16px;margin:2px 0 0;flex:0 0 auto}
.pc-at .pc-at-checks small{display:block;color:#616161;font-size:13px}
.pc-at .pc-at-tabs{display:flex;gap:8px;flex-wrap:wrap}
.pc-at .pc-at-card{border:1px solid #ebebeb;border-radius:10px;padding:12px}
.pc-at input[type=file]{font:inherit;font-size:13px}
`;

/** Wrap admin tool sections so TOOL_CSS applies; spaces the cards like the page does. */
export function ToolScope({ children }: { children: ReactNode }) {
  return (
    <div className="pc-at">
      <style>{TOOL_CSS}</style>
      {children}
    </div>
  );
}
