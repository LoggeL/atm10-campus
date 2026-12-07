import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import { campusPage } from '../src/campus-page.js';
const page=name=>readFileSync(new URL('../public/'+name+'.html',import.meta.url),'utf8');
test('dashboard, orders and project planning share one set of workspace destinations',()=>{
  const nav=page('campus-header');
  for(const key of ['dashboard','atm-star','orders','tech','projects','placement','watercity'])assert.equal(nav.split('data-section="'+key+'"').length,2,key);
  for(const key of ['app','projects','erebor-dashboard'])assert.match(page(key),/<!-- campus-navigation -->/);
  assert.doesNotMatch(nav,/bauzaehler|dreierbetrieb/);
  const rendered=campusPage('<!doctype html><html><head><link rel="stylesheet" href="/assets/docs.css?v=20261207-atm10-v1"></head><body><!-- campus-navigation --></body></html>',null,'docs');
  assert.match(rendered,/campus-tokens\.css\?v=/);
  assert.match(rendered,/campus-ui\.css\?v=/);
  assert.match(rendered,/campus-nav\.css\?v=/);
});
