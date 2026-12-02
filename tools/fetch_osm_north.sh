#!/bin/sh
# Northern strip: The Grid (north of 5th St) up to the Tar River. Cached to data/osm_north.json; merged at bake time.
S=35.6120; W=-77.3770; N=35.6230; E=-77.3540
Q="[out:json][timeout:180];(way[\"building\"]($S,$W,$N,$E);way[\"highway\"]($S,$W,$N,$E);way[\"landuse\"]($S,$W,$N,$E);way[\"leisure\"]($S,$W,$N,$E);way[\"natural\"]($S,$W,$N,$E);relation[\"natural\"~\"wood|water\"]($S,$W,$N,$E);way[\"waterway\"]($S,$W,$N,$E);relation[\"waterway\"]($S,$W,$N,$E);way[\"amenity\"~\"parking\"]($S,$W,$N,$E);node[\"natural\"=\"tree\"]($S,$W,$N,$E););out body;>;out skel qt;"
wait=10
for i in 1 2 3 4 5 6 7; do
  curl -sS -A "campus-sim-bake/1.0" --data-urlencode "data=$Q" https://overpass-api.de/api/interpreter -o data/osm_north.tmp
  if head -c 20 data/osm_north.tmp | grep -q '{'; then mv data/osm_north.tmp data/osm_north.json; echo ok; exit 0; fi
  echo "retry in $wait s"; sleep $wait; wait=$((wait*2))
done
exit 1
