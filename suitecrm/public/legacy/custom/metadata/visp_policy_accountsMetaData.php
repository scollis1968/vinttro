<?php
// created: 2026-12-22 11:38:33
$dictionary["visp_policy_accounts"] = array (
  'true_relationship_type' => 'one-to-many',
  'relationships' => 
  array (
    'visp_policy_accounts' => 
    array (
      'lhs_module' => 'Accounts',
      'lhs_table' => 'accounts',
      'lhs_key' => 'id',
      'rhs_module' => 'visp_policy',
      'rhs_table' => 'visp_policy',
      'rhs_key' => 'id',
      'relationship_type' => 'many-to-many',
      'join_table' => 'visp_policy_accounts_c',
      'join_key_lhs' => 'visp_policy_accountsaccounts_ida',
      'join_key_rhs' => 'visp_policy_accountsvisp_policy_idb',
    ),
  ),
  'table' => 'visp_policy_accounts_c',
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
      'name' => 'visp_policy_accountsaccounts_ida',
      'type' => 'varchar',
      'len' => 36,
    ),
    4 => 
    array (
      'name' => 'visp_policy_accountsvisp_policy_idb',
      'type' => 'varchar',
      'len' => 36,
    ),
  ),
  'indices' => 
  array (
    0 => 
    array (
      'name' => 'visp_policy_accountsspk',
      'type' => 'primary',
      'fields' => 
      array (
        0 => 'id',
      ),
    ),
    1 => 
    array (
      'name' => 'visp_policy_accounts_ida1',
      'type' => 'index',
      'fields' => 
      array (
        0 => 'visp_policy_accountsaccounts_ida',
      ),
    ),
    2 => 
    array (
      'name' => 'visp_policy_accounts_alt',
      'type' => 'alternate_key',
      'fields' => 
      array (
        0 => 'visp_policy_accountsvisp_policy_idb',
      ),
    ),
  ),
);