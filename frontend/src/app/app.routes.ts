import { Routes } from '@angular/router';
import { Login } from './login';
import { Mesario } from './mesario';
import { Admin, Auditor, Validador } from './paineis';
import { Urna } from './urna';

export const routes: Routes = [
  { path: '', component: Login },
  { path: 'mesario', component: Mesario },
  { path: 'urna/:identificador', component: Urna },
  { path: 'urna', component: Urna },
  { path: 'admin', component: Admin },
  { path: 'auditor', component: Auditor },
  { path: 'validar', component: Validador },
];
