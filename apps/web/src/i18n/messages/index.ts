/**
 * Registry of every namespace. One file per module/task; add a new one here
 * only together with the team leader (namespaces are shared).
 */
import admin from './admin';
import auth from './auth';
import common from './common';
import dashboard from './dashboard';
import deliveries from './deliveries';
import invoicing from './invoicing';
import nav from './nav';
import payments from './payments';
import products from './products';
import purchasing from './purchasing';
import receiving from './receiving';
import reference from './reference';
import reports from './reports';
import sales from './sales';
import settings from './settings';
import stock from './stock';

export const MESSAGES = {
  common,
  nav,
  auth,
  dashboard,
  products,
  admin,
  settings,
  reference,
  stock,
  purchasing,
  receiving,
  sales,
  deliveries,
  invoicing,
  payments,
  reports,
};

export type Namespace = keyof typeof MESSAGES;
export type NamespaceTree<N extends Namespace> = (typeof MESSAGES)[N]['en'];
