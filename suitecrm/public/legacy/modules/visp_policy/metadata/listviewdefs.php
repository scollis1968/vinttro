<?php
$module_name = 'visp_policy';
$listViewDefs [$module_name] = 
array (
  'NAME' => 
  array (
    'width' => '32%',
    'label' => 'LBL_NAME',
    'default' => true,
    'link' => true,
  ),
  'VISP_POLICY_ACCOUNTS_NAME' => 
  array (
    'type' => 'relate',
    'link' => true,
    'label' => 'LBL_VISP_POLICY_ACCOUNTS_FROM_ACCOUNTS_TITLE',
    'id' => 'VISP_POLICY_ACCOUNTSACCOUNTS_IDA',
    'width' => '10%',
    'default' => true,
  ),
  'IS_LATEST' => 
  array (
    'type' => 'bool',
    'default' => true,
    'label' => 'LBL_IS_LATEST',
    'width' => '10%',
  ),
  'POLICY_STATUS' => 
  array (
    'type' => 'enum',
    'studio' => 'visible',
    'label' => 'LBL_POLICY_STATUS',
    'width' => '10%',
    'default' => true,
  ),
  'ACTURIS_ROOT_POLICY_REF' => 
  array (
    'type' => 'varchar',
    'label' => 'LBL_ACTURIS_ROOT_POLICY_REF',
    'width' => '10%',
    'default' => true,
  ),
  'ACTURIS_VERSION_REF' => 
  array (
    'type' => 'varchar',
    'label' => 'LBL_ACTURIS_VERSION_REF',
    'width' => '10%',
    'default' => true,
  ),
  'BUSINESS_EVENT' => 
  array (
    'type' => 'enum',
    'studio' => 'visible',
    'label' => 'LBL_BUSINESS_EVENT',
    'width' => '10%',
    'default' => true,
  ),
  'ASSIGNED_USER_NAME' => 
  array (
    'width' => '9%',
    'label' => 'LBL_ASSIGNED_TO_NAME',
    'module' => 'Employees',
    'id' => 'ASSIGNED_USER_ID',
    'default' => true,
  ),
);
