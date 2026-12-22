<?php
$module_name = 'visp_policy';
$viewdefs [$module_name] = 
array (
  'DetailView' => 
  array (
    'templateMeta' => 
    array (
      'form' => 
      array (
        'buttons' => 
        array (
          0 => 'EDIT',
          1 => 'DUPLICATE',
          2 => 'DELETE',
          3 => 'FIND_DUPLICATES',
        ),
      ),
      'maxColumns' => '2',
      'widths' => 
      array (
        0 => 
        array (
          'label' => '10',
          'field' => '30',
        ),
        1 => 
        array (
          'label' => '10',
          'field' => '30',
        ),
      ),
      'useTabs' => true,
      'tabDefs' => 
      array (
        'DEFAULT' => 
        array (
          'newTab' => true,
          'panelDefault' => 'expanded',
        ),
        'LBL_EDITVIEW_PANEL3' => 
        array (
          'newTab' => true,
          'panelDefault' => 'expanded',
        ),
      ),
      'syncDetailEditViews' => true,
    ),
    'panels' => 
    array (
      'default' => 
      array (
        0 => 
        array (
          0 => 'name',
          1 => 'assigned_user_name',
        ),
        1 => 
        array (
          0 => 'description',
          1 => 
          array (
            'name' => 'visp_policy_accounts_name',
          ),
        ),
        2 => 
        array (
          0 => 
          array (
            'name' => 'inception_date',
            'label' => 'LBL_INCEPTION_DATE',
          ),
          1 => 
          array (
            'name' => 'expiry_date',
            'label' => 'LBL_EXPIRY_DATE',
          ),
        ),
        3 => 
        array (
          0 => 
          array (
            'name' => 'acturis_root_policy_ref',
            'label' => 'LBL_ACTURIS_ROOT_POLICY_REF',
          ),
          1 => 
          array (
            'name' => 'superseded_by',
            'studio' => 'visible',
            'label' => 'LBL_SUPERSEDED_BY',
          ),
        ),
        4 => 
        array (
          0 => 
          array (
            'name' => 'gwp',
            'label' => 'LBL_GWP',
          ),
          1 => 
          array (
            'name' => 'commission_income',
            'label' => 'LBL_COMMISSION_INCOME',
          ),
        ),
        5 => 
        array (
          0 => '',
          1 => '',
        ),
      ),
      'lbl_editview_panel3' => 
      array (
        0 => 
        array (
          0 => 
          array (
            'name' => 'source_system',
            'studio' => 'visible',
            'label' => 'LBL_SOURCE_SYSTEM',
          ),
        ),
        1 => 
        array (
          0 => 
          array (
            'name' => 'risk_detail',
            'studio' => 'visible',
            'label' => 'LBL_RISK_DETAIL',
          ),
        ),
      ),
    ),
  ),
);
