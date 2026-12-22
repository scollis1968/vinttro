<?php 
 //WARNING: The contents of this file are auto-generated


// created: 2026-12-22 11:38:33
$dictionary["visp_vehicle"]["fields"]["visp_policy_visp_vehicle"] = array (
  'name' => 'visp_policy_visp_vehicle',
  'type' => 'link',
  'relationship' => 'visp_policy_visp_vehicle',
  'source' => 'non-db',
  'module' => 'visp_policy',
  'bean_name' => 'visp_policy',
  'vname' => 'LBL_VISP_POLICY_VISP_VEHICLE_FROM_VISP_POLICY_TITLE',
);


// created: 2026-12-22 11:38:31
$dictionary["visp_vehicle"]["fields"]["visp_vehicle_accounts"] = array (
  'name' => 'visp_vehicle_accounts',
  'type' => 'link',
  'relationship' => 'visp_vehicle_accounts',
  'source' => 'non-db',
  'module' => 'Accounts',
  'bean_name' => 'Account',
  'vname' => 'LBL_VISP_VEHICLE_ACCOUNTS_FROM_ACCOUNTS_TITLE',
);


// created: 2026-12-22 11:38:31
$dictionary["visp_vehicle"]["fields"]["visp_vehicle_visp_vehicle_check"] = array (
  'name' => 'visp_vehicle_visp_vehicle_check',
  'type' => 'link',
  'relationship' => 'visp_vehicle_visp_vehicle_check',
  'source' => 'non-db',
  'module' => 'visp_vehicle_check',
  'bean_name' => 'visp_vehicle_check',
  'side' => 'right',
  'vname' => 'LBL_VISP_VEHICLE_VISP_VEHICLE_CHECK_FROM_VISP_VEHICLE_CHECK_TITLE',
);


// created: 2026-12-22 11:38:31
$dictionary["visp_vehicle"]["fields"]["visp_vehicle_opportunities"] = array (
  'name' => 'visp_vehicle_opportunities',
  'type' => 'link',
  'relationship' => 'visp_vehicle_opportunities',
  'source' => 'non-db',
  'module' => 'Opportunities',
  'bean_name' => 'Opportunity',
  'vname' => 'LBL_VISP_VEHICLE_OPPORTUNITIES_FROM_OPPORTUNITIES_TITLE',
);


// created: 2026-12-22 11:38:32
$dictionary["visp_vehicle"]["fields"]["visp_fleet_visp_vehicle"] = array (
  'name' => 'visp_fleet_visp_vehicle',
  'type' => 'link',
  'relationship' => 'visp_fleet_visp_vehicle',
  'source' => 'non-db',
  'module' => 'visp_fleet',
  'bean_name' => 'visp_fleet',
  'vname' => 'LBL_VISP_FLEET_VISP_VEHICLE_FROM_VISP_FLEET_TITLE',
  'id_name' => 'visp_fleet_visp_vehiclevisp_fleet_ida',
);
$dictionary["visp_vehicle"]["fields"]["visp_fleet_visp_vehicle_name"] = array (
  'name' => 'visp_fleet_visp_vehicle_name',
  'type' => 'relate',
  'source' => 'non-db',
  'vname' => 'LBL_VISP_FLEET_VISP_VEHICLE_FROM_VISP_FLEET_TITLE',
  'save' => true,
  'id_name' => 'visp_fleet_visp_vehiclevisp_fleet_ida',
  'link' => 'visp_fleet_visp_vehicle',
  'table' => 'visp_fleet',
  'module' => 'visp_fleet',
  'rname' => 'name',
);
$dictionary["visp_vehicle"]["fields"]["visp_fleet_visp_vehiclevisp_fleet_ida"] = array (
  'name' => 'visp_fleet_visp_vehiclevisp_fleet_ida',
  'type' => 'link',
  'relationship' => 'visp_fleet_visp_vehicle',
  'source' => 'non-db',
  'reportable' => false,
  'side' => 'right',
  'vname' => 'LBL_VISP_FLEET_VISP_VEHICLE_FROM_VISP_VEHICLE_TITLE',
);


// created: 2026-12-22 11:38:31
$dictionary["visp_vehicle"]["fields"]["visp_vehicle_visp_vehicle_issue"] = array (
  'name' => 'visp_vehicle_visp_vehicle_issue',
  'type' => 'link',
  'relationship' => 'visp_vehicle_visp_vehicle_issue',
  'source' => 'non-db',
  'module' => 'visp_vehicle_issue',
  'bean_name' => 'visp_vehicle_issue',
  'side' => 'right',
  'vname' => 'LBL_VISP_VEHICLE_VISP_VEHICLE_ISSUE_FROM_VISP_VEHICLE_ISSUE_TITLE',
);


// created: 2026-12-22 11:38:31
$dictionary["visp_vehicle"]["fields"]["visp_vehicle_notes"] = array (
  'name' => 'visp_vehicle_notes',
  'type' => 'link',
  'relationship' => 'visp_vehicle_notes',
  'source' => 'non-db',
  'module' => 'Notes',
  'bean_name' => 'Note',
  'side' => 'right',
  'vname' => 'LBL_VISP_VEHICLE_NOTES_FROM_NOTES_TITLE',
);


// created: 2026-12-22 11:38:31
$dictionary["visp_vehicle"]["fields"]["visp_vehicle_contacts"] = array (
  'name' => 'visp_vehicle_contacts',
  'type' => 'link',
  'relationship' => 'visp_vehicle_contacts',
  'source' => 'non-db',
  'module' => 'Contacts',
  'bean_name' => 'Contact',
  'vname' => 'LBL_VISP_VEHICLE_CONTACTS_FROM_CONTACTS_TITLE',
);

?>