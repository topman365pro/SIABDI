'use client';

import React, { useEffect, useRef } from 'react';
import type LType from 'leaflet';

interface GeofenceMapProps {
  mode: 'picker' | 'viewer';
  schoolLat: number;
  schoolLng: number;
  radiusMeters: number;
  studentLat?: number | null;
  studentLng?: number | null;
  studentAccuracy?: number | null;
  onSchoolCoordsChange?: (lat: number, lng: number) => void;
  heightClass?: string;
}

export function GeofenceMap({
  mode,
  schoolLat,
  schoolLng,
  radiusMeters,
  studentLat,
  studentLng,
  studentAccuracy,
  onSchoolCoordsChange,
  heightClass = 'h-[320px]',
}: GeofenceMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const schoolMarkerRef = useRef<LType.Marker | null>(null);
  const schoolCircleRef = useRef<LType.Circle | null>(null);
  const studentMarkerRef = useRef<LType.Marker | null>(null);
  const studentAccuracyRef = useRef<LType.Circle | null>(null);
  const onChangeRef = useRef(onSchoolCoordsChange);
  onChangeRef.current = onSchoolCoordsChange;

  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      if (!containerRef.current || mapRef.current) return;
      const L = (await import('leaflet')).default;
      if (cancelled || !containerRef.current) return;

      const map = L.map(containerRef.current, {
        center: [schoolLat, schoolLng],
        zoom: 17,
      });

      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19,
      }).addTo(map);

      const schoolIcon = L.divIcon({
        className: 'siabsen-school-pin',
        html: `<div style="width:28px;height:28px;border-radius:9999px;background:#154d42;border:3px solid #d5f386;box-shadow:0 4px 12px rgba(21,55,43,0.35);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:12px;">S</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      const marker = L.marker([schoolLat, schoolLng], {
        icon: schoolIcon,
        draggable: mode === 'picker',
      })
        .addTo(map)
        .bindPopup('Titik Pusat Sekolah');

      const circle = L.circle([schoolLat, schoolLng], {
        radius: radiusMeters,
        color: '#154d42',
        weight: 2,
        fillColor: '#709544',
        fillOpacity: 0.16,
      }).addTo(map);

      if (mode === 'picker') {
        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          onChangeRef.current?.(
            Number(pos.lat.toFixed(6)),
            Number(pos.lng.toFixed(6)),
          );
        });
        map.on('click', (e: LType.LeafletMouseEvent) => {
          onChangeRef.current?.(
            Number(e.latlng.lat.toFixed(6)),
            Number(e.latlng.lng.toFixed(6)),
          );
        });
      }

      mapRef.current = map;
      schoolMarkerRef.current = marker;
      schoolCircleRef.current = circle;
    }

    initMap();

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      schoolMarkerRef.current = null;
      schoolCircleRef.current = null;
      studentMarkerRef.current = null;
      studentAccuracyRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    const map = mapRef.current;
    const marker = schoolMarkerRef.current;
    const circle = schoolCircleRef.current;
    if (!map || !marker || !circle) return;

    marker.setLatLng([schoolLat, schoolLng]);
    circle.setLatLng([schoolLat, schoolLng]);
    circle.setRadius(radiusMeters);

    if (
      mode === 'viewer' &&
      studentLat !== null &&
      studentLat !== undefined &&
      studentLng !== null &&
      studentLng !== undefined
    ) {
      import('leaflet').then(({ default: L }) => {
        if (!mapRef.current) return;
        const studentIcon = L.divIcon({
          className: 'siabsen-student-pin',
          html: `<div style="width:18px;height:18px;border-radius:9999px;background:#245b43;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.35);"></div>`,
          iconSize: [18, 18],
          iconAnchor: [9, 9],
        });

        if (!studentMarkerRef.current) {
          studentMarkerRef.current = L.marker([studentLat, studentLng], {
            icon: studentIcon,
          })
            .addTo(mapRef.current)
            .bindPopup('Lokasi Anda');
        } else {
          studentMarkerRef.current.setLatLng([studentLat, studentLng]);
        }

        if (studentAccuracy && studentAccuracy > 0) {
          if (!studentAccuracyRef.current) {
            studentAccuracyRef.current = L.circle([studentLat, studentLng], {
              radius: studentAccuracy,
              color: '#48829e',
              weight: 1,
              fillColor: '#48829e',
              fillOpacity: 0.1,
            }).addTo(mapRef.current);
          } else {
            studentAccuracyRef.current.setLatLng([studentLat, studentLng]);
            studentAccuracyRef.current.setRadius(studentAccuracy);
          }
        }

        const bounds = L.latLngBounds([
          [schoolLat, schoolLng],
          [studentLat, studentLng],
        ]);
        mapRef.current.fitBounds(bounds.pad(0.35), { maxZoom: 18 });
      });
    } else {
      map.panTo([schoolLat, schoolLng]);
    }
  }, [mode, schoolLat, schoolLng, radiusMeters, studentLat, studentLng, studentAccuracy]);

  return (
    <div
      ref={containerRef}
      className={`w-full overflow-hidden rounded-[12px] border border-[#dfe7e1] bg-[#eef3ef] ${heightClass}`}
    />
  );
}
