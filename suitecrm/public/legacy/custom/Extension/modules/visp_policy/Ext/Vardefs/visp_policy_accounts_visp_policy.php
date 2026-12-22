<?php
// created: 2026-12-22 11:38:33
$dictionary["visp_policy"]["fields"]["visp_policy_accounts"] = array (
  'name' => 'visp_policy_accounts',
  'type' => 'link',
  'relationship' => 'visp_policy_accounts',
  'source' => 'non-db',
  'module' => 'Accounts',
  'bean_name' => 'Account',
  'vname' => 'LBL_VISP_POLICY_ACCOUNTS_FROM_ACCOUNTS_TITLE',
  'id_name' => 'visp_policy_accountsaccounts_ida',
);
$dictionary["visp_policy"]["fields"]["visp_policy_accounts_name"] = array (
  'name' => 'visp_policy_accounts_name',
  'type' => 'relate',
  'source' => 'non-db',
  'vname' => 'LBL_VISP_POLICY_ACCOUNTS_FROM_ACCOUNTS_TITLE',
  'save' => true,
  'id_name' => 'visp_policy_accountsaccounts_ida',
  'link' => 'visp_policy_accounts',
  'table' => 'accounts',
  'module' => 'Accounts',
  'rname' => 'name',
);
$dictionary["visp_policy"]["fields"]["visp_policy_accountsaccounts_ida"] = array (
  'name' => 'visp_policy_accountsaccounts_ida',
  'type' => 'link',
  'relationship' => 'visp_policy_accounts',
  'source' => 'non-db',
  'reportable' => false,
  'side' => 'right',
  'vname' => 'LBL_VISP_POLICY_ACCOUNTS_FROM_VISP_POLICY_TITLE',
);
