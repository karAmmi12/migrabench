/**
 * Écran 1 : recherche de dossiers.
 * Remplace : WEB-INF/jsp/recherche.jsp, SearchAction, SearchForm,
 * validation.xml (form searchForm), struts-config (/recherche, /rechercher).
 * Fiche de comportement : PARITE.md à la racine.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { LigneRecherche } from '../../../shared/contrat.js';
import { formaterDate } from '../../../shared/dates.js';
import { message } from '../../../shared/messages.js';
import { estStatut, libelleStatut } from '../../../shared/statuts.js';
import type { ErreurValidation, ChampRecherche, ValeursRecherche } from '../../../shared/validation.js';
import { ErreurHttp, type ServeurDossiers } from '../../api/serveur.js';
import { Cadre, Ligne, ListeErreurs, useTitre } from '../../composants/Cadre.js';
import { PageErreurHttp } from '../../composants/PageErreurHttp.js';
import { Lien, naviguer } from '../../routeur.js';

type Etat =
  | { type: 'repos' }
  | { type: 'chargement' }
  | { type: 'resultats'; lignes: LigneRecherche[] }
  | { type: 'refusee'; erreurs: ErreurValidation<ChampRecherche>[] }
  | { type: 'echec'; status: number; detail?: string | undefined };

/** Valeurs du formulaire d'après l'adresse (le formulaire est envoyé en GET). */
export function valeursDepuisAdresse(search: string): ValeursRecherche {
  const p = new URLSearchParams(search);
  const lire = (nom: string) => p.get(nom) ?? '';
  const statut = lire('status');
  return {
    number: lire('number'),
    applicant: lire('applicant'),
    // Un statut inconnu s'affiche « Tous », comme le <select> de la JSP.
    status: estStatut(statut) ? statut : '',
    filedFrom: lire('filedFrom'),
    filedTo: lire('filedTo'),
  };
}

export function adresseRecherche(valeurs: ValeursRecherche): string {
  const p = new URLSearchParams({
    number: valeurs.number,
    applicant: valeurs.applicant,
    status: valeurs.status,
    filedFrom: valeurs.filedFrom,
    filedTo: valeurs.filedTo,
  });
  return `/rechercher.do?${p}`;
}

interface Props {
  api: ServeurDossiers;
  pathname: string;
  search: string;
}

export function Recherche({ api, pathname, search }: Props) {
  useTitre('Recherche de dossiers');
  const lancee = pathname === '/rechercher.do';
  const [valeurs, setValeurs] = useState<ValeursRecherche>(() => valeursDepuisAdresse(search));
  const [etat, setEtat] = useState<Etat>(lancee ? { type: 'chargement' } : { type: 'repos' });
  const champNumero = useRef<HTMLInputElement>(null);

  // html:form focus="number" : le focus est sur « Numéro » à l'ouverture de l'écran.
  useEffect(() => {
    champNumero.current?.focus();
  }, []);

  useEffect(() => {
    if (!lancee) return;
    const controle = new AbortController();
    api
      .rechercher(valeursDepuisAdresse(search), controle.signal)
      .then((resultat) => {
        setEtat(resultat.type === 'lignes' ? { type: 'resultats', lignes: resultat.lignes } : { type: 'refusee', erreurs: resultat.erreurs });
      })
      .catch((e: unknown) => {
        if (controle.signal.aborted) return;
        setEtat(e instanceof ErreurHttp ? { type: 'echec', status: e.status, detail: e.detail } : { type: 'echec', status: 500 });
      });
    return () => controle.abort();
    // L'écran est recréé à chaque navigation (clé du routeur) : une seule recherche par adresse.
  }, []);

  if (etat.type === 'echec') return <PageErreurHttp status={etat.status} message={etat.detail} />;

  const modifier = (champ: keyof ValeursRecherche) => (e: { target: { value: string } }) =>
    setValeurs((v) => ({ ...v, [champ]: e.target.value }));

  const envoyer = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    naviguer(adresseRecherche(valeurs));
  };

  return (
    <Cadre titre="Recherche de dossiers" occupe={etat.type === 'chargement'}>
      <Ligne>
        {etat.type === 'refusee' ? <ListeErreurs messages={etat.erreurs.map((e) => message(e.cle))} /> : null}
        <form name="searchForm" method="get" action="/rechercher.do" onSubmit={envoyer}>
          <table border={0} cellPadding={2} cellSpacing={0}>
            <tbody>
              <tr>
                <td>
                  <label htmlFor="number">Numéro</label>
                </td>
                <td>
                  <input type="text" name="number" id="number" size={10} ref={champNumero} value={valeurs.number} onChange={modifier('number')} />
                </td>
              </tr>
              <tr>
                <td>
                  <label htmlFor="applicant">Demandeur</label>
                </td>
                <td>
                  <input type="text" name="applicant" id="applicant" size={30} value={valeurs.applicant} onChange={modifier('applicant')} />
                </td>
              </tr>
              <tr>
                <td>
                  <label htmlFor="status">Statut</label>
                </td>
                <td>
                  <select name="status" id="status" value={valeurs.status} onChange={modifier('status')}>
                    <option value="">Tous</option>
                    <option value="BROUILLON">Brouillon</option>
                    <option value="EN_INSTRUCTION">En instruction</option>
                    <option value="REMIS">Remis</option>
                  </select>
                </td>
              </tr>
              <tr>
                <td>
                  <label htmlFor="filedFrom">Déposé du</label>
                </td>
                <td>
                  <input type="text" name="filedFrom" id="filedFrom" size={10} value={valeurs.filedFrom} onChange={modifier('filedFrom')} />
                </td>
              </tr>
              <tr>
                <td>
                  <label htmlFor="filedTo">Déposé au</label>
                </td>
                <td>
                  <input type="text" name="filedTo" id="filedTo" size={10} value={valeurs.filedTo} onChange={modifier('filedTo')} />
                </td>
              </tr>
              <tr>
                <td>&nbsp;</td>
                <td>
                  <input type="submit" value="Rechercher" disabled={etat.type === 'chargement'} />
                </td>
              </tr>
            </tbody>
          </table>
        </form>
      </Ligne>
      {etat.type === 'resultats' ? (
        <Ligne>
          {etat.lignes.length === 0 ? <p>Aucun dossier ne correspond à vos critères.</p> : <Resultats lignes={etat.lignes} />}
        </Ligne>
      ) : null}
    </Cadre>
  );
}

function Resultats({ lignes }: { lignes: LigneRecherche[] }) {
  return (
    <table border={1} cellPadding={3} cellSpacing={0}>
      <thead>
        <tr>
          <th>Numéro</th>
          <th>Demandeur</th>
          <th>Objet</th>
          <th>Statut</th>
          <th>Déposé le</th>
        </tr>
      </thead>
      <tbody>
        {lignes.map((ligne) => (
          <tr key={ligne.number}>
            <td>
              <Lien href={`/fiche.do?number=${encodeURIComponent(ligne.number)}`}>{ligne.number}</Lien>
            </td>
            {/* La JSP écrit le demandeur avec filter="false" (HTML non échappé) : ici il est
                toujours affiché comme du texte, jamais interprété. Voir PARITE.md. */}
            <td>{ligne.applicant}</td>
            <td>{ligne.subject}</td>
            <td>{libelleStatut(ligne.status)}</td>
            <td>{formaterDate(ligne.filedOn)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
