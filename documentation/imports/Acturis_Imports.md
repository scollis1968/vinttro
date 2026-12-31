# Acturis Import process.

## Dev Process

1. Make sure worker process is running.

    In Dev the worker process (acturis-watcher) runs from inside docker, it scans the inbox directory inside acturisimports.

    ```
       cd ~/git/vinttro
       docker compose restart acturis-watcher
       docker compose logs -f acturis-watcher
    ```
    [D:\data\vinttro\acturisImports](D:\data\vinttro\acturisImports)
    
    Some useful debug commands:-
    ```
    docker exec -it vinttro_db mysql -u root -p suitecrm -e "SELECT acturis_version_ref, COUNT(*) AS cnt, GROUP_CONCAT(name SEPARATOR ' | ') AS names FROM visp_policy WHERE deleted = 0 GROUP BY acturis_version_ref HAVING cnt > 1;"

    docker exec -it vinttro_db mysql -u root -p suitecrm -e "DELETE FROM visp_policy WHERE name LIKE 'Acturis Risk Stub%' OR acturis_version_ref = 'Version Ref.';"

    docker exec -it vinttro_db mysql -u root -p suitecrm -e "SELECT acturis_version_ref, name, LENGTH(risk_detail) AS risk_len FROM visp_policy WHERE deleted = 0 AND acturis_version_ref IN ('144308538','146591940','148970181','149654777','152996391');"

    docker exec -it vinttro_redis redis-cli -n 1 GET "client_summary:24d78c06-efab-476f-a772-3dbd7009c540" | grep -o '"tab_label":"[^"]*"'
    ```

## UAT Process
1. Make sure worker process is running.

    In UAT the worker process runs as a systemctl process :-

    First connect to the VM using ssh in the browser.
    ```
    sudo systemctl start acturis-watcher
    sudo journalctl -u acturis-watcher -f
    ```

    It scans the directory specified in /var/www/vinttro-api/.env
    ```
    ACTURIS_MOUNT_PATH=/mnt/vinttro_data_import/acturis
    ```

    The storage account is mounted using :-
    ```
    .\rclone copy "D:\data\vinttro\acturisImports\risk_1.csv" vinttro_uat_data:visp-prod-data/data-transfer/from-acturis/inbox

    .\rclone copy "D:\data\vinttro\acturisImports" vinttro_uat_data:visp-prod-data/data-transfer/from-acturis/inbox --include "*.csv" --max-depth 1 --dry-run
    ```
    
    Map the storage account to a local Drive :

    1. Install [winfsp](https://winfsp.dev/rel/)
    2. Install [rClone](https://rclone.org/install/)
        [Intel/AMD - 64 Bit](https://downloads.rclone.org/rclone-current-windows-amd64.zip)
    3.  Configure rClone
    ``` powershell
    notepad (.\rclone config file | Select-Object -Last 1)


    ```
    4. Useful commands
    ```
    .\rclone copy "D:\data\vinttro\acturisImports\risk_1.csv" vinttro_uat_data:visp-prod-data/data-transfer/from-acturis/inbox

    .\rclone copy "D:\data\vinttro\acturisImports" vinttro_uat_data:visp-prod-data/data-transfer/from-acturis/inbox --include "*.csv" --max-depth 1 --dry-run
    ```
    

