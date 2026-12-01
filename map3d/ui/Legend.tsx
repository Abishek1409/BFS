// Compact colour legend for the six Table_Status values, shown inline in the top bar (Req 5.4).
import { STATUS_META, STATUS_ORDER } from '../lib/status.ts';
import { statusStyle } from './LiveMapContext.tsx';

export function Legend() {
  return (
    <ul className="lm-legend" aria-label="Table status legend">
      {STATUS_ORDER.map(s => (
        <li key={s} style={statusStyle(s)}>
          <span className="lm-dot" aria-hidden="true" />
          {STATUS_META[s].label}
        </li>
      ))}
    </ul>
  );
}
