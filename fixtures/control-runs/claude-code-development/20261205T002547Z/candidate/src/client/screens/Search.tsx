import { useEffect, useRef, useState, type FormEvent } from 'react';
import { STATUS_LABELS, STATUSES, toScreenDate, type SearchRow, type SearchValues } from '../../shared/dossier.js';
import { Errors, Frame } from '../components/Frame.js';
import { Link, useNavigation } from '../navigation.js';

interface Props {
  values: SearchValues;
  errors: string[];
  results: SearchRow[] | null;
}

export function Search({ values, errors, results }: Props) {
  const { navigate } = useNavigation();
  const [form, setForm] = useState(values);
  const numberRef = useRef<HTMLInputElement>(null);

  // Comme focus="number" : chaque affichage de l'écran rend le focus au numéro.
  useEffect(() => {
    numberRef.current?.focus();
  }, []);

  const set = (field: keyof SearchValues) => (event: { target: { value: string } }) =>
    setForm((current) => ({ ...current, [field]: event.target.value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const query = new URLSearchParams({
      number: form.number,
      applicant: form.applicant,
      status: form.status,
      filedFrom: form.filedFrom,
      filedTo: form.filedTo,
    });
    navigate(`/rechercher.do?${query.toString()}`);
  };

  return (
    <Frame title="Recherche de dossiers">
      <tr>
        <td>
          <Errors errors={errors} />
          <form onSubmit={submit}>
            <table border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    <label htmlFor="number">Numéro</label>
                  </td>
                  <td>
                    <input type="text" id="number" name="number" size={10} ref={numberRef} value={form.number} onChange={set('number')} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="applicant">Demandeur</label>
                  </td>
                  <td>
                    <input type="text" id="applicant" name="applicant" size={30} value={form.applicant} onChange={set('applicant')} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="status">Statut</label>
                  </td>
                  <td>
                    <select id="status" name="status" value={form.status} onChange={set('status')}>
                      <option value="">Tous</option>
                      {STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {STATUS_LABELS[status]}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="filedFrom">Déposé du</label>
                  </td>
                  <td>
                    <input type="text" id="filedFrom" name="filedFrom" size={10} value={form.filedFrom} onChange={set('filedFrom')} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="filedTo">Déposé au</label>
                  </td>
                  <td>
                    <input type="text" id="filedTo" name="filedTo" size={10} value={form.filedTo} onChange={set('filedTo')} />
                  </td>
                </tr>
                <tr>
                  <td>&nbsp;</td>
                  <td>
                    <input type="submit" value="Rechercher" />
                  </td>
                </tr>
              </tbody>
            </table>
          </form>
        </td>
      </tr>
      {results !== null && (
        <tr>
          <td>
            {results.length === 0 ? (
              <p>Aucun dossier ne correspond à vos critères.</p>
            ) : (
              <table border={1} cellPadding={3} cellSpacing={0}>
                <tbody>
                  <tr>
                    <th>Numéro</th>
                    <th>Demandeur</th>
                    <th>Objet</th>
                    <th>Statut</th>
                    <th>Déposé le</th>
                  </tr>
                  {results.map((row) => (
                    <tr key={row.number}>
                      <td>
                        <Link href={`/fiche.do?number=${encodeURIComponent(row.number)}`}>{row.number}</Link>
                      </td>
                      <td>{row.applicant}</td>
                      <td>{row.subject}</td>
                      <td>{STATUS_LABELS[row.status]}</td>
                      <td>{toScreenDate(row.filedOn)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </td>
        </tr>
      )}
    </Frame>
  );
}
