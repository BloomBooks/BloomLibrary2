#!/usr/bin/env bash
# Copies the site in ./build to an S3 bucket, then removes what this build no longer has.
#
# Usage: deploy-to-s3.sh <bucket> [--keep-other-folders] [--keep-robots-txt]
#   --keep-other-folders  remove old files only at the bucket's root and in the folders the build
#                         makes (static, bloom-player, translations); leave any other folder alone.
#                         Without it, anything in the bucket that the build lacks is removed.
#   --keep-robots-txt     neither upload nor remove robots.txt.
#
# Nothing is removed until every new file is in place. A file that is missing from the bucket even
# for a moment gets S3's redirect for missing pages, and Cloudflare caches that redirect under the
# file's real name: visitors then load the home page's HTML in place of the file.
set -euo pipefail

bucket="s3://$1"
shift

cleanupScope=()
robots=()
for option in "$@"; do
    case "$option" in
        --keep-other-folders)
            cleanupScope=(--exclude "*/*" --include "static/*" --include "bloom-player/*" --include "translations/*")
            ;;
        --keep-robots-txt)
            robots=(--exclude "robots.txt")
            ;;
        *)
            echo "Unknown option: $option" >&2
            exit 1
            ;;
    esac
done

# The files whose names carry the build's hash, and bloom-player's files, are cached for a year.
# Nothing refers to the new ones until the new index.html goes up in the next step.
aws s3 cp build "$bucket" --recursive --cache-control max-age=31536000 \
    --exclude "*" --include "static/*" --include "bloom-player/*" --exclude "*.htm" "${robots[@]}"

# Everything else must not be cached: the root files, including index.html, the translations, and
# any htm file, especially bloom-player's. Each upload replaces its file in place.
aws s3 cp build "$bucket" --recursive --cache-control no-cache \
    --exclude "static/*" --exclude "bloom-player/*" --include "*.htm" "${robots[@]}"

# Remove what the previous build had and this one doesn't, such as the old hashed files. Every
# file of this build is already up with the same size, so with --size-only this uploads nothing.
aws s3 sync build "$bucket" --delete --size-only "${cleanupScope[@]}" "${robots[@]}"
