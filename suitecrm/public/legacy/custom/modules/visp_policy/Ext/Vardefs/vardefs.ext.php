<?php 
 //WARNING: The contents of this file are auto-generated


// created: 2026-12-22 11:38:33
$dictionary["visp_policy"]["fields"]["visp_policy_contacts"] = array (
  'name' => 'visp_policy_contacts',
  'type' => 'link',
  'relationship' => 'visp_policy_contacts',
  'source' => 'non-db',
  'module' => 'Contacts',
  'bean_name' => 'Contact',
  'vname' => 'LBL_VISP_POLICY_CONTACTS_FROM_CONTACTS_TITLE',
);


// created: 2026-12-22 11:38:33
$dictionary["visp_policy"]["fields"]["visp_policy_visp_vehicle"] = array (
  'name' => 'visp_policy_visp_vehicle',
  'type' => 'link',
  'relationship' => 'visp_policy_visp_vehicle',
  'source' => 'non-db',
  'module' => 'visp_vehicle',
  'bean_name' => 'visp_vehicle',
  'vname' => 'LBL_VISP_POLICY_VISP_VEHICLE_FROM_VISP_VEHICLE_TITLE',
);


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


// created: 2026-12-22 11:38:33
$dictionary["visp_policy"]["fields"]["visp_policy_opportunities"] = array (
  'name' => 'visp_policy_opportunities',
  'type' => 'link',
  'relationship' => 'visp_policy_opportunities',
  'source' => 'non-db',
  'module' => 'Opportunities',
  'bean_name' => 'Opportunity',
  'vname' => 'LBL_VISP_POLICY_OPPORTUNITIES_FROM_OPPORTUNITIES_TITLE',
);

?>