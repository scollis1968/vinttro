<?php
if (!defined("sugarEntry") || !sugarEntry) die("Not A Valid Entry Point");

class EnsureCustomIndexes
{
    public function run($event, $arguments)
    {
        $db = DBManagerFactory::getInstance();
        $indexes = array(
            array("table" => "contacts_cstm",      "name" => "idx_contacts_cstm_acturis_ref",      "col" => "acturis_contact_ref_c"),
            array("table" => "opportunities_cstm", "name" => "idx_opportunities_cstm_policy_ref",  "col" => "acturis_policy_ref_c"),
            array("table" => "opportunities_cstm", "name" => "idx_opportunities_cstm_version_ref", "col" => "acturis_version_ref_c"),
            array("table" => "accounts",           "name" => "idx_accounts_name_deleted",          "col" => "name, deleted"),
        );

        foreach ($indexes as $idx) {
            $table = $idx["table"];
            $name  = $idx["name"];
            $col   = $idx["col"];

            // Verify table and first column exist before creating index
            $firstCol = trim(explode(",", $col)[0]);
            $colCheck = $db->query("SHOW COLUMNS FROM `{$table}` LIKE '{$firstCol}'");
            if (!$colCheck || !$db->fetchByAssoc($colCheck)) {
                continue;
            }

            $idxCheck = $db->query("SHOW INDEX FROM `{$table}` WHERE Key_name = '{$name}'");
            if ($idxCheck && !$db->fetchByAssoc($idxCheck)) {
                $db->query("CREATE INDEX `{$name}` ON `{$table}` ({$col})");
            }
        }
    }
}
