export type BallState = 'plain' | 'match' | 'bonus' | 'drawn' | 'uncertain';

const two = (n: number) => String(n).padStart(2, '0');

const LABEL: Record<BallState, string> = {
  plain: '',
  match: ' (ربح)',
  bonus: ' (الرقم الإضافي)',
  drawn: '',
  uncertain: ' (مش أكيد)',
};

export function Ball({ n, state = 'plain', small = false }: { n: number; state?: BallState; small?: boolean }) {
  return (
    <span className={`ball ${state}${small ? ' small' : ''}`} aria-label={`${n}${LABEL[state]}`}>
      {two(n)}
    </span>
  );
}

/** A ticket line, with matched numbers (and the bonus) filled in. */
export function Line({
  numbers,
  matched = [],
  bonus,
  reveal = false,
}: {
  numbers: number[];
  matched?: number[];
  bonus?: number | null;
  reveal?: boolean;
}) {
  return (
    <div className={`balls${reveal ? ' reveal' : ''}`}>
      {numbers.map((n) => (
        <Ball key={n} n={n} state={matched.includes(n) ? 'match' : n === bonus ? 'bonus' : 'plain'} />
      ))}
    </div>
  );
}
