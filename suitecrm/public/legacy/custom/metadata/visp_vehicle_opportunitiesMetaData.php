<?php
// created: 2026-12-22 11:38:31
$dictionary["visp_vehicle_opportunities"] = array (
  'true_relationship_type' => 'many-to-many',
  'relationships' => 
  array (
    'visp_vehicle_opportunities' => 
    array (
      'lhs_module' => 'visp_vehicle',
      'lhs_table' => 'visp_vehicle',
      'lhs_key' => 'id',
      'rhs_module' => 'Opportunities',
      'rhs_table' => 'opportunities',
      'rhs_key' => 'id',
      'relationship_type' => 'many-to-many',
      'join_table' => 'visp_vehicle_opportunities_c',
      'join_key_lhs' => 'visp_vehicle_opportunitiesvisp_vehicle_ida',
      'join_key_rhs' => 'visp_vehicle_opportunitiesopportunities_idb',
    ),
  ),
  'table' => 'visp_vehicle_opportunities_c',
  'fields' => 
  array (
    0 => 
    array (
      'name' => 'id',
      'type' => 'varchar',
      'len' => 36,
    ),
    1 => 
    array (
      'name' => 'date_modified',
      'type' => 'datetime',
    ),
    2 => 
    array (
      'name' => 'deleted',
      'type' => 'bool',
      'len' => '1',
      'default' => '0',
      'required' => true,
    ),
    3 => 
    array (
      'name' => 'visp_vehicle_opportunitiesvisp_vehicle_ida',
      'type' => 'varchar',
      'len' => 36,
    ),
    4 => 
    array (
      'name' => 'visp_vehicle_opportunitiesopportunities_idb',
      'type' => 'varchar',
      'len' => 36,
    ),
  ),
  'indices' => 
  array (
    0 => 
    array (
      'name' => 'visp_vehicle_opportunitiesspk',
      'type' => 'primary',
      'fields' => 
      array (
        0 => 'id',
      ),
    ),
    1 => 
    array (
      'name' => 'visp_vehicle_opportunities_alt',
      'type' => 'alternate_key',
      'fields' => 
      array (
        0 => 'visp_vehicle_opportunitiesvisp_vehicle_ida',
        1 => 'visp_vehicle_opportunitiesopportunities_idb',
      ),
    ),
  ),
);