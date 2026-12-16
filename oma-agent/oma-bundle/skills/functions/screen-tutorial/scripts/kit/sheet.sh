#!/bin/zsh
# Frame sheet: sheet.sh <video> <out.png> [cols] [times...]  (default 16 evenly spread frames)
V=$1; O=$2; COLS=${3:-4}; shift 3 2>/dev/null
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 $V)
TMP=$(mktemp -d); i=0
TIMES=("$@"); if [ ${#TIMES[@]} -eq 0 ]; then for k in $(seq 0 15); do TIMES+=($(python3 -c "print(round(0.4+($D-0.8)*$k/15,2))")); done; fi
W=$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 $V | awk -F, '{print ($2>$1)?300:640}')
for t in $TIMES; do i=$((i+1)); ffmpeg -v error -y -ss $t -i $V -frames:v 1 -vf "scale=$W:-1" $TMP/$(printf %02d $i).png; done
ffmpeg -v error -y -pattern_type glob -i "$TMP/*.png" -filter_complex "tile=${COLS}x$(( (i+COLS-1)/COLS )):padding=6:color=white" $O
rm -rf $TMP; echo $O
