<?php 
 //WARNING: The contents of this file are auto-generated


// created: 2026-12-22 11:38:31
$dictionary["Account"]["fields"]["visp_vehicle_accounts"] = array (
  'name' => 'visp_vehicle_accounts',
  'type' => 'link',
  'relationship' => 'visp_vehicle_accounts',
  'source' => 'non-db',
  'module' => 'visp_vehicle',
  'bean_name' => 'visp_vehicle',
  'vname' => 'LBL_VISP_VEHICLE_ACCOUNTS_FROM_VISP_VEHICLE_TITLE',
);


// created: 2026-12-22 11:38:33
$dictionary["Account"]["fields"]["visp_policy_accounts"] = array (
  'name' => 'visp_policy_accounts',
  'type' => 'link',
  'relationship' => 'visp_policy_accounts',
  'source' => 'non-db',
  'module' => 'visp_policy',
  'bean_name' => 'visp_policy',
  'side' => 'right',
  'vname' => 'LBL_VISP_POLICY_ACCOUNTS_FROM_VISP_POLICY_TITLE',
);


 // created: 2025-10-08 13:30:47
$dictionary['Account']['fields']['jjwg_maps_lat_c']['inline_edit']=1;

 

 // created: 2025-10-08 13:30:46
$dictionary['Account']['fields']['jjwg_maps_lng_c']['inline_edit']=1;

 

 // created: 2025-10-08 13:30:47
$dictionary['Account']['fields']['jjwg_maps_address_c']['inline_edit']=1;

 

 // created: 2025-10-08 13:30:47
$dictionary['Account']['fields']['jjwg_maps_geocode_status_c']['inline_edit']=1;

 

 // created: 2025-11-12 15:23:36
$dictionary['Account']['fields']['account_type']['name']='account_type';
$dictionary['Account']['fields']['account_type']['inline_edit']=true;
$dictionary['Account']['fields']['account_type']['massupdate']='1';
$dictionary['Account']['fields']['account_type']['options']='account_type_dom';
$dictionary['Account']['fields']['account_type']['comments']='The Company is of this type';
$dictionary['Account']['fields']['account_type']['merge_filter']='disabled';
$dictionary['Account']['fields']['account_type']['unified_search']=true;

 
?>