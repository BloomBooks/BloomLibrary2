#!/usr/bin/env bash
# Copies the site in ./build to an S3 bucket, then removes what this build no longer has.
# Run it from the repo root, after the build.
#
# Usage: deploy-to-s3.sh <bucket> [--keep-other-folders] [--keep-robots-txt]
#   --keep-other-folders  remove old files only at the bucket's root and in the folders the build
#                         makes (static, bloom-player, translations); leave any other folder alone.
#                         Without it, anything in the bucket that the build lacks is removed.
#   --keep-robots-txt     neither upload nor remove robots.txt.
#
# Nothing is removed until every new file is in place. A file that is missing from the bucket even
# for a moment gets S3's redirect for missing pages, and Cloudflare caches that redirect under the
# file's real name: visitors then load the home page's HTML in place of the file. For the same
# reason, two deploys to one bucket must not overlap (the workflow's concurrency group).
set -euo pipefail

if [ -z "${1:-}" ]; then
    echo "Usage: deploy-to-s3.sh <bucket> [--keep-other-folders] [--keep-robots-txt]" >&2
    exit 1
fi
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

# The last step removes whatever the bucket has and ./build lacks, so an empty or wrong ./build
# would empty the site.
if [ ! -f build/index.html ] || [ -z "$(ls -A build/static 2>/dev/null)" ]; then
    echo "No built site in $(pwd)/build (it needs index.html and static/)." >&2
    exit 1
fi

# (The ${a[@]+"${a[@]}"} form passes an empty array as nothing, also in bash before 4.4.)

# The files whose names carry the build's hash, and bloom-player's files, are cached for a year.
# Nothing refers to the new ones until the new index.html goes up last.
aws s3 cp build "$bucket" --recursive --cache-control max-age=31536000 \
    --exclude "*" --include "static/*" --include "bloom-player/*" --exclude "*.htm"

# Everything else must not be cached: the root files, the translations, and any htm file,
# especially bloom-player's. Each upload replaces its file in place.
aws s3 cp build "$bucket" --recursive --cache-control no-cache \
    --exclude "static/*" --exclude "bloom-player/*" --include "*.htm" --exclude "index.html" \
    ${robots[@]+"${robots[@]}"}

# index.html last, so that everything it refers to is already there.
aws s3 cp build/index.html "$bucket/index.html" --cache-control no-cache

# Remove what the previous build had and this one doesn't, such as the old hashed files. Every
# file of this build is already up with the same size, so with --size-only this uploads nothing.
# Were it to upload something, that file would lack its cache-control, and the bucket would have
# changed under this deploy; so a dry run checks first, and the deploy stops before removing
# anything.
sync=(aws s3 sync build "$bucket" --delete --size-only --no-progress
    ${cleanupScope[@]+"${cleanupScope[@]}"} ${robots[@]+"${robots[@]}"})
plan=$("${sync[@]}" --dryrun)
if grep -q "upload:" <<<"$plan"; then
    echo "$plan"
    echo "The bucket changed during this deploy; the cleanup would upload files. Removed nothing." >&2
    exit 1
fi
"${sync[@]}"
