#!/bin/bash
# Essentia models (MTG, Universitat Pompeu Fabra) for scripts/track_review.py and scripts/radio_scan.py
set -e; mkdir -p /tmp/models; cd /tmp/models; B=https://essentia.upf.edu/models
wget -q $B/feature-extractors/discogs-effnet/discogs-effnet-bs64-1.pb
for f in genre_discogs400/genre_discogs400-discogs-effnet-1 voice_instrumental/voice_instrumental-discogs-effnet-1 \
         danceability/danceability-discogs-effnet-1 mood_party/mood_party-discogs-effnet-1 mood_relaxed/mood_relaxed-discogs-effnet-1 \
         mood_aggressive/mood_aggressive-discogs-effnet-1 approachability/approachability_regression-discogs-effnet-1 \
         engagement/engagement_regression-discogs-effnet-1; do
  wget -q $B/classification-heads/$f.pb && wget -q $B/classification-heads/$f.json || echo "missing $f"
done
