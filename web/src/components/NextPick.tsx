import type { NextPickDto } from '../lib/api';
import { Line } from './Ball';

/** Suggested numbers for the next draw, at the bottom of the home page. Only a few accounts get any. */
export function NextPick({ pick }: { pick: NextPickDto }) {
  return (
    <section className="section">
      <h2>أرقام مقترحة</h2>
      <div className="next-pick">
        <div className="draw">
          <strong>{pick.drawTitle}</strong>
          <span className="muted">{pick.drawDay}</span>
        </div>
        <Line numbers={pick.main} />
        <p className="muted">{pick.note}</p>
      </div>
    </section>
  );
}
