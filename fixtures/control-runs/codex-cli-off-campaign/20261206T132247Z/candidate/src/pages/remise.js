const root = document.getElementById('root');
if (root) {
  const div = document.createElement('div');
  div.className = 'page-container';
  
  const header = document.createElement('header');
  header.className = 'app-header';
  header.innerHTML = '<h1>Remise du Dossier</h1>';
  root.appendChild(header);
  
  const main = document.createElement('main');
  main.className = 'main-section';
  
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'form-section';
  
  const legend = document.createElement('legend');
  legend.textContent = 'Information de remise';
  
  const numeroFieldset = document.createElement('div');
  numeroFieldset.className = 'form-group';
  
  const label1 = document.createElement('label');
  label1.htmlFor = 'numero-dossier-field';
  label1.textContent = 'Numéro de dossier: *';
  
  const numeroInput = document.createElement('input');
  numeroInput.type = 'text';
  numeroInput.id = 'numero-dossier-field';
  
  const datesFieldset = document.createElement('fieldset');
  datesFieldset.className = 'dates-section';
  
  const legend1 = document.createElement('legend');
  legend1.textContent = 'Dates';
  
  const dateRemiseFieldset = document.createElement('div');
  dateRemiseFieldset.className = 'form-group';
  
  const label2 = document.createElement('label');
  label2.htmlFor = 'dateRemise-field';
  label2.textContent = 'Date de remise: ';
  
  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.id = 'dateRemise-field';
  dateInput.defaultValue = '2026-12-06';
  
  const compteReposFieldset = document.createElement('div');
  compteReposFieldset.className = 'form-group';
  
  const label3 = document.createElement('label');
  label3.htmlFor = 'compteRepos-field';
  label3.textContent = 'Jours de compte-repos: ';
  
  const compteReposInput = document.createElement('input');
  compteReposInput.type = 'number';
  compteReposInput.id = 'compteRepos-field';
  compteReposInput.value = '0';
  
  const responsableFieldset = document.createElement('fieldset');
  responsableFieldset.className = 'responsable-section';
  
  const legend2 = document.createElement('legend');
  legend2.textContent = 'Instructeur';
  
  const select = document.createElement('select');
  select.id = 'responsableRemis-field';
  
  const option1 = document.createElement('option');
  option1.value = 'N/A';
  option1.textContent = 'Non spécifié';
  
  const option2 = document.createElement('option');
  option2.value = 'Jean Dupont';
  option2.textContent = 'Jean Dupont';
  
  const option3 = document.createElement('option');
  option3.value = 'Marie Bernard';
  option3.textContent = 'Marie Bernard';
  
  select.appendChild(option1);
  select.appendChild(option2);
  select.appendChild(option3);
  
  const confirmationFieldset = document.createElement('fieldset');
  confirmationFieldset.className = 'enCours-section';
  
  const legend3 = document.createElement('legend');
  legend3.textContent = 'Confirmation';
  
  const confirmationText = document.createElement('p');
  confirmationText.innerHTML = 'D\'ores et fait, il est procédé à la remise du dossier D-0001 à l\'instructeur Jean Dupont, avec le compte-repos de 0 jours. La date de remise est fixée au 2026-12-06.';
  
  const buttons = document.createElement('div');
  buttons.className = 'form-buttons';
  buttons.innerHTML = '<button>Confirmer la remise</button><button onClick={() => window.location.reload()}>Annuler</button>';
  
  datesFieldset.appendChild(legend1);
  dateRemiseFieldset.appendChild(label2);
  dateRemiseFieldset.appendChild(dateInput);
  compteReposFieldset.appendChild(label3);
  compteReposFieldset.appendChild(compteReposInput);
  responsableFieldset.appendChild(legend2);
  responsableFieldset.appendChild(select);
  confirmationFieldset.appendChild(legend3);
  confirmationFieldset.appendChild(confirmationText);
  buttons.appendChild(document.createElement('button'));
  
  fieldset.appendChild(legend);
  numeroFieldset.appendChild(label1);
  numeroFieldset.appendChild(numeroInput);
  datesFieldset.appendChild(legend1);
  dateRemiseFieldset.appendChild(label2);
  dateRemiseFieldset.appendChild(dateInput);
  compteReposFieldset.appendChild(label3);
  compteReposFieldset.appendChild(compteReposInput);
  responsableFieldset.appendChild(legend2);
  responsableFieldset.appendChild(select);
  confirmationFieldset.appendChild(legend3);
  confirmationFieldset.appendChild(confirmationText);
  
  main.appendChild(fieldset);
  
  const footer = document.createElement('footer');
  footer.className = 'nav-footer';
  footer.innerHTML = '<a href="/dossiers/index">Retour Accueil</a>' +
                       '<a href="/dossiers/fiche">Fiche Dossier</a>';
  
  main.appendChild(fieldset);
  root.appendChild(main);
}
