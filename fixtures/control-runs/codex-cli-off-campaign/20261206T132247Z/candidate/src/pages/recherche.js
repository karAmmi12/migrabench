const root = document.getElementById('root');
if (root) {
  const div = document.createElement('div');
  div.className = 'page-container';
  
  const header = document.createElement('header');
  header.className = 'app-header';
  header.innerHTML = '<h1>Recherche de Dossiers</h1>';
  root.appendChild(header);
  
  const main = document.createElement('main');
  main.className = 'main-section';
  
  const form = document.createElement('fieldset');
  form.className = 'search-form';
  
  const label1 = document.createElement('label');
  label1.htmlFor = 'numero-field';
  label1.textContent = 'Numéro de dossier: * ';
  
  const numeroInput = document.createElement('input');
  numeroInput.type = 'text';
  numeroInput.id = 'numero-field';
  numeroInput.placeholder = 'Ex: D-0123';
  
  const label2 = document.createElement('label');
  label2.htmlFor = 'titre-field';
  label2.textContent = 'Titre: ';
  
  const titreInput = document.createElement('input');
  titreInput.type = 'text';
  titreInput.id = 'titre-field';
  titreInput.placeholder = 'Rechercher par titre...';
  
  const statusFieldset = document.createElement('fieldset');
  statusFieldset.className = 'status-filters';
  
  const legend1 = document.createElement('legend');
  legend1.textContent = 'Statut';
  
  const radio1 = document.createElement('label');
  radio1.htmlFor = 'status-filter-all';
  radio1.name = 'status-filter';
  radio1.textContent = 'Tous';
  radio1.checked = true;
  
  const radio2 = document.createElement('label');
  radio2.htmlFor = 'status-filter-open';
  radio2.name = 'status-filter';
  radio2.textContent = 'En cours';
  
  const radio3 = document.createElement('label');
  radio3.htmlFor = 'status-filter-closed';
  radio3.name = 'status-filter';
  radio3.textContent = 'Remis';
  
  const buttons = document.createElement('div');
  buttons.className = 'form-buttons';
  buttons.innerHTML = '<button>Rechercher</button><button>Effacer</button>';
  
  form.appendChild(label1);
  form.appendChild(numeroInput);
  form.appendChild(label2);
  form.appendChild(titreInput);
  form.appendChild(statusFieldset);
  form.appendChild(buttons);
  
  const table = document.createElement('table');
  table.className = 'dossier-table';
  
  const footer = document.createElement('footer');
  footer.className = 'nav-footer';
  footer.innerHTML = '<a href="/dossiers/index">Retour Accueil</a>' +
                       '<button onClick={() => window.location.href="/dossiers/fiche"}>Fiche Dossier</button>' +
                       '<button onClick={() => window.location.href="/dossiers/remise"}>Remise du Dossier</button>';
  
  main.appendChild(form);
  main.appendChild(table);
  root.appendChild(main);
}
