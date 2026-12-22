<?php
 // created: 2026-12-22 11:38:33
$layout_defs["Opportunities"]["subpanel_setup"]['visp_policy_opportunities'] = array (
  'order' => 100,
  'module' => 'visp_policy',
  'subpanel_name' => 'default',
  'sort_order' => 'asc',
  'sort_by' => 'id',
  'title_key' => 'LBL_VISP_POLICY_OPPORTUNITIES_FROM_VISP_POLICY_TITLE',
  'get_subpanel_data' => 'visp_policy_opportunities',
  'top_buttons' => 
  array (
    0 => 
    array (
      'widget_class' => 'SubPanelTopButtonQuickCreate',
    ),
    1 => 
    array (
      'widget_class' => 'SubPanelTopSelectButton',
      'mode' => 'MultiSelect',
    ),
  ),
);
