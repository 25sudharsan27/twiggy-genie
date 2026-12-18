import { ALLERGENS, CITIES, DIETS } from '../constants';

type Profile = { diet: string; city: string; budget: number; allergens: string[] };
type Props<T extends Profile> = { value: T; onChange: (v: T) => void };

/** Diet, city, budget and allergen chips: shared by sign-up and the profile editor. */
export function ProfileFields<T extends Profile>({ value, onChange }: Props<T>) {
  const toggleAllergen = (a: string) =>
    onChange({ ...value, allergens: value.allergens.includes(a) ? value.allergens.filter((x) => x !== a) : [...value.allergens, a] });

  return (
    <div className="pf">
      <label>Diet
        <select value={value.diet} onChange={(e) => onChange({ ...value, diet: e.target.value })}>
          {DIETS.map((d) => <option key={d}>{d}</option>)}
        </select>
      </label>
      <label>City
        <select value={value.city} onChange={(e) => onChange({ ...value, city: e.target.value })}>
          {CITIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      <label>Budget ₹
        <input type="number" value={value.budget} onChange={(e) => onChange({ ...value, budget: +e.target.value })} />
      </label>
      <div className="chips">
        {ALLERGENS.map((a) => (
          <span key={a} className={'chip ' + (value.allergens.includes(a) ? 'on' : '')} onClick={() => toggleAllergen(a)}>{a}</span>
        ))}
      </div>
    </div>
  );
}
