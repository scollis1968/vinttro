<?php 
 //WARNING: The contents of this file are auto-generated


// created: 2026-12-22 11:38:33
$dictionary["Contact"]["fields"]["visp_policy_contacts"] = array (
  'name' => 'visp_policy_contacts',
  'type' => 'link',
  'relationship' => 'visp_policy_contacts',
  'source' => 'non-db',
  'module' => 'visp_policy',
  'bean_name' => 'visp_policy',
  'vname' => 'LBL_VISP_POLICY_CONTACTS_FROM_VISP_POLICY_TITLE',
);


// created: 2026-12-22 11:38:31
$dictionary["Contact"]["fields"]["visp_vehicle_contacts"] = array (
  'name' => 'visp_vehicle_contacts',
  'type' => 'link',
  'relationship' => 'visp_vehicle_contacts',
  'source' => 'non-db',
  'module' => 'visp_vehicle',
  'bean_name' => 'visp_vehicle',
  'vname' => 'LBL_VISP_VEHICLE_CONTACTS_FROM_VISP_VEHICLE_TITLE',
);


// created: 2026-12-22 11:38:32
$dictionary["Contact"]["fields"]["visp_fleet_memberships_contacts"] = array (
  'name' => 'visp_fleet_memberships_contacts',
  'type' => 'link',
  'relationship' => 'visp_fleet_memberships_contacts',
  'source' => 'non-db',
  'module' => 'visp_fleet_memberships',
  'bean_name' => 'visp_fleet_memberships',
  'side' => 'right',
  'vname' => 'LBL_VISP_FLEET_MEMBERSHIPS_CONTACTS_FROM_VISP_FLEET_MEMBERSHIPS_TITLE',
);


// created: 2026-12-22 11:38:32
$dictionary["Contact"]["fields"]["visp_driver_contacts"] = array (
  'name' => 'visp_driver_contacts',
  'type' => 'link',
  'relationship' => 'visp_driver_contacts',
  'source' => 'non-db',
  'module' => 'visp_driver',
  'bean_name' => 'visp_driver',
  'vname' => 'LBL_VISP_DRIVER_CONTACTS_FROM_VISP_DRIVER_TITLE',
  'id_name' => 'visp_driver_contactsvisp_driver_ida',
);
$dictionary["Contact"]["fields"]["visp_driver_contacts_name"] = array (
  'name' => 'visp_driver_contacts_name',
  'type' => 'relate',
  'source' => 'non-db',
  'vname' => 'LBL_VISP_DRIVER_CONTACTS_FROM_VISP_DRIVER_TITLE',
  'save' => true,
  'id_name' => 'visp_driver_contactsvisp_driver_ida',
  'link' => 'visp_driver_contacts',
  'table' => 'visp_driver',
  'module' => 'visp_driver',
  'rname' => 'name',
);
$dictionary["Contact"]["fields"]["visp_driver_contactsvisp_driver_ida"] = array (
  'name' => 'visp_driver_contactsvisp_driver_ida',
  'type' => 'link',
  'relationship' => 'visp_driver_contacts',
  'source' => 'non-db',
  'reportable' => false,
  'side' => 'left',
  'vname' => 'LBL_VISP_DRIVER_CONTACTS_FROM_VISP_DRIVER_TITLE',
);


 // created: 2025-10-08 13:30:47
$dictionary['Contact']['fields']['jjwg_maps_lat_c']['inline_edit']=1;

 

 // created: 2025-10-08 13:30:47
$dictionary['Contact']['fields']['jjwg_maps_lng_c']['inline_edit']=1;

 

 // created: 2026-06-04 09:42:34
$dictionary['Contact']['fields']['portal_active_c']['inline_edit']='1';
$dictionary['Contact']['fields']['portal_active_c']['labelValue']='VIsP Portal Active';

 

 // created: 2025-10-08 13:30:47
$dictionary['Contact']['fields']['jjwg_maps_address_c']['inline_edit']=1;

 

 // created: 2026-11-24 03:28:27
$dictionary['Contact']['fields']['acturis_ref_c']['inline_edit']='1';
$dictionary['Contact']['fields']['acturis_ref_c']['labelValue']='acturis ref';

 

 // created: 2026-11-24 05:39:30
$dictionary['Contact']['fields']['product_c']['inline_edit']='1';
$dictionary['Contact']['fields']['product_c']['labelValue']='product';

 

 // created: 2026-05-28 22:27:23
$dictionary['Contact']['fields']['is_driver_c']['inline_edit']='1';
$dictionary['Contact']['fields']['is_driver_c']['labelValue']='is driver';

 

 // created: 2026-12-15 01:42:03
$dictionary['Contact']['fields']['acturis_contact_ref_c']['inline_edit']='1';
$dictionary['Contact']['fields']['acturis_contact_ref_c']['labelValue']='acturis contact ref';

 

 // created: 2026-11-24 03:36:23
$dictionary['Contact']['fields']['known_client_verified_c']['inline_edit']='1';
$dictionary['Contact']['fields']['known_client_verified_c']['labelValue']='known client verified';

 

 // created: 2026-01-24 15:30:41
$dictionary['Contact']['fields']['photo']['name']='photo';
$dictionary['Contact']['fields']['photo']['inline_edit']=true;
$dictionary['Contact']['fields']['photo']['help']='Photo help text';
$dictionary['Contact']['fields']['photo']['merge_filter']='disabled';
$dictionary['Contact']['fields']['photo']['unified_search']=true;
$dictionary['Contact']['fields']['photo']['border']='1';
$dictionary['Contact']['fields']['photo']['width']='160';
$dictionary['Contact']['fields']['photo']['height']='160';

 

 // created: 2026-11-24 03:33:46
$dictionary['Contact']['fields']['sync_status_c']['inline_edit']='1';
$dictionary['Contact']['fields']['sync_status_c']['labelValue']='sync status';

 

 // created: 2025-10-08 13:30:47
$dictionary['Contact']['fields']['jjwg_maps_geocode_status_c']['inline_edit']=1;

 
?>