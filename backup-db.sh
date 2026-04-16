#!/bin/bash
DB="/home/alessio/visual-memory/data/db.sqlite"
LAST_BACKUP="/home/alessio/visual-memory/.last_backup"

if [ "$DB" -nt "$LAST_BACKUP" ]; then
    rclone copy "$DB" gdrive:backups/visual-memory/
    touch "$LAST_BACKUP"
fi
