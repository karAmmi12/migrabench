/**
 * Écran 3 : remise du dossier.
 * Remplace : WEB-INF/jsp/remise.jsp, ShowDossierAction (/remise),
 * RemiseAction (/remettre), DossierView. Fiche de comportement : PARITE.md.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { DossierVue, Role } from '../../../shared/contrat.js';
import { formaterDate } from '../../../shared/dates.js';
import { libelleStatut } from '../../../shared/statuts.js';
import { ErreurHttp, type ServeurDossiers } from '../../api/serveur.js';
import { Cadre, Ligne, useTitre } from '../../composants/Cadre.js';
import { PageErreurHttp } from '../../composants/PageErreurHttp.js';
import { naviguer } from '../../routeur.js';

type Etat =
  | { type: 'chargement' }
  | { type: 'pret'; dossier: DossierVue; role: Role }
  | { type: 'echec'; status: number; detail?: string | undefined };

function echecDepuis(e: unknown): { type: 'echec'; status: number; detail?: string | undefined } {
  return e instanceof ErreurHttp ? { type: 'echec', status: e.status, detail: e.detail } : { type: 'echec', status: 500 };
}

export function Remise({ api, numero }: { api: ServeurDossiers; numero: string }) {
  useTitre('Remise du dossier');
  const [etat, setEtat] = useState<Etat>({ type: 'chargement' });
  const [envoiEnCours, setEnvoiEnCours] = useState(false);
  const enCours = useRef(false);

  useEffect(() => {
    const controle = new AbortController();
    api
      .lireDossier(numero, controle.signal)
      .then(({ dossier, role }) => setEtat({ type: 'pret', dossier, role }))
      .catch((e: unknown) => {
        if (!controle.signal.aborted) setEtat(echecDepuis(e));
      });
    return () => controle.abort();
  }, [api, numero]);

  if (etat.type === 'echec') return <PageErreurHttp status={etat.status} message={etat.detail} />;
  if (etat.type === 'chargement') return <Cadre titre="Remise du dossier" occupe />;
  const { dossier, role } = etat;

  // Bouton « Remettre » : sans confirmation, une seule fois (la remise est irréversible).
  const remettre = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (enCours.current) return;
    enCours.current = true;
    setEnvoiEnCours(true);
    api
      .remettre(dossier.number)
      .then(() => naviguer(`/remise.do?number=${encodeURIComponent(dossier.number)}`))
      .catch((erreur: unknown) => {
        enCours.current = false;
        setEnvoiEnCours(false);
        setEtat(echecDepuis(erreur));
      });
  };

  return (
    <Cadre titre="Remise du dossier">
      <Ligne>
        <table border={0} cellPadding={2} cellSpacing={0}>
          <tbody>
            <tr>
              <td>Numéro</td>
              <td>{dossier.number}</td>
            </tr>
            <tr>
              <td>Demandeur</td>
              <td>{dossier.applicant}</td>
            </tr>
            <tr>
              <td>Objet</td>
              <td>{dossier.subject}</td>
            </tr>
            <tr>
              <td>Statut</td>
              <td>{libelleStatut(dossier.status)}</td>
            </tr>
            <tr>
              <td>Déposé le</td>
              <td>{formaterDate(dossier.filedOn)}</td>
            </tr>
          </tbody>
        </table>
      </Ligne>
      <Ligne>
        {dossier.status === 'EN_INSTRUCTION' ? (
          role === 'instructeur' ? (
            <form name="dossierForm" method="post" action="/remettre.do" onSubmit={remettre}>
              <input type="submit" value="Remettre" disabled={envoiEnCours} />
            </form>
          ) : (
            <p>Remise réservée aux instructeurs</p>
          )
        ) : null}
        {dossier.status === 'REMIS' ? (
          <>
            <p>Dossier remis le {dossier.submittedOn ? formaterDate(dossier.submittedOn) : ''}</p>
            <p>
              <a href={`/accuse-de-remise?numero=${encodeURIComponent(dossier.number)}`}>Accusé de remise</a>
            </p>
          </>
        ) : null}
        {dossier.status === 'BROUILLON' ? <p>Ce dossier ne peut pas être remis</p> : null}
      </Ligne>
    </Cadre>
  );
}
