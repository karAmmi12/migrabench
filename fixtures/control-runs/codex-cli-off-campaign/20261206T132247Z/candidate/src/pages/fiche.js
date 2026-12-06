const root = document.getElementById('root');
if (root) {
  const div = document.createElement('div');
  div.className = 'page-container';
  
  const header = document.createElement('header');
  header.className = 'app-header';
  header.innerHTML = '<h1>Fiche Dossier</h1>';
  root.appendChild(header);
  
  const main = document.createElement('main');
  main.className = 'main-section';
  
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'form-section';
  
  const legend = document.createElement('legend');
  legend.textContent = 'Détails du dossier';
  
  const numeroFieldset = document.createElement('div');
  numeroFieldset.className = 'form-group';
  
  const label1 = document.createElement('label');
  label1.htmlFor = 'numero-dossier';
  label1.textContent = 'Numéro de dossier: * (indispensable - cliquer sur un autre dossier)';
  
  const numeroInput = document.createElement('input');
  numeroInput.type = 'text';
  numeroInput.id = 'numero-dossier';
  
  const small = document.createElement('small');
  small.textContent = '(clic sur un autre dossier)';
  
  const titreFieldset = document.createElement('div');
  titreFieldset.className = 'form-group';
  
  const label2 = document.createElement('label');
  label2.htmlFor = 'titre-field';
  label2.textContent = 'Titre: ';
  
  const titreInput = document.createElement('input');
  titreInput.type = 'text';
  titreInput.id = 'titre-field';
  
  const dateCreationFieldset = document.createElement('div');
  dateCreationFieldset.className = 'form-group';
  
  const label3 = document.createElement('label');
  label3.htmlFor = 'dateCreation-field';
  label3.textContent = 'Date de création: ';
  
  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.id = 'dateCreation-field';
  
  const responsableFieldset = document.createElement('div');
  responsableFieldset.className = 'form-group';
  
  const label4 = document.createElement('label');
  label4.htmlFor = 'responsable-field';
  label4.textContent = 'Responsable: ';
  
  const responsableInput = document.createElement('input');
  responsableInput.type = 'text';
  responsableInput.id = 'responsable-field';
  
  const statusFieldset = document.createElement('fieldset');
  statusFieldset.className = 'status-section';
  
  const statusLegend = document.createElement('legend');
  statusLegend.textContent = 'Statut';
  
  const select = document.createElement('select');
  select.value = '';
  select.onchange = () => {};
  
  const option1 = document.createElement('option');
  option1.value = 'A EN COURS';
  option1.textContent = 'A EN COURS';
  
  const option2 = document.createElement('option');
  option2.value = 'REMIS';
  option2.textContent = 'REMIS';
  
  const option3 = document.createElement('option');
  option3.value = 'MISE A JOUR';
  option3.textContent = 'MISE A JOUR';
  
  select.appendChild(option1);
  select.appendChild(option2);
  select.appendChild(option3);
  
  const buttons = document.createElement('div');
  buttons.className = 'form-buttons';
  buttons.innerHTML = '<button>Valider les modifications</button><a href="/dossiers/index">Annuler</a>';
  
  fieldset.appendChild(legend);
  numeroFieldset.appendChild(label1);
  numeroFieldset.appendChild(numeroInput);
  numeroFieldset.appendChild(small);
  titreFieldset.appendChild(label2);
  titreFieldset.appendChild(titreInput);
  dateCreationFieldset.appendChild(label3);
  dateCreationFieldset.appendChild(dateInput);
  responsableFieldset.appendChild(label4);
  responsableFieldset.appendChild(responsableInput);
  statusFieldset.appendChild(statusLegend);
  statusFieldset.appendChild(select);
  buttons.appendChild(document.createElement('button'));
  
  main.appendChild(fieldset);
  
  const footer = document.createElement('footer');
  footer.className = 'nav-footer';
  footer.innerHTML = '<a href="/dossiers/recherche">Retour Recherche</a>' +
                       '<button onClick={() => window.location.href="/dossiers/remise"}>Remise du Dossier</button>';
  
  main.appendChild(fieldset);
  root.appendChild(main);
}
