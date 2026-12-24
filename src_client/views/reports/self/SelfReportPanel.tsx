import React from 'react'

export function SelfReportPanel({ children }: React.PropsWithChildren) {
  return <div className="health-stack health-full-popup self-report-panel">
    <style href="dsh-health-self-report-panel" precedence="default">{css}</style>
    {children}
  </div>
}

const css = `
  .health-wrap > .health-panel .self-report-panel {
    box-sizing: border-box;
    height: 100%;
    overflow: auto;
    padding: calc(var(--dsh-frame-top-clearance, 0px) + 12px) 14px 20px;
    align-content: start;
    overflow-wrap: anywhere;

    h2 { margin: 0; flex: 1; }
    .health-actions { gap: 6px; }
  }
`
