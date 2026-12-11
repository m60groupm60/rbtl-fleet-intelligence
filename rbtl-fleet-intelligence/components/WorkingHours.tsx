'use client';

import {
  useEffect,
  useState,
  useMemo,
  useCallback
} from 'react';

import { browserClient } from '@/lib/supabase';

type Work = {
  driver_id: string;
  reservation_id: string;
  work_date: string;
  driver_name: string;
  clock_in: string | null;
  clock_out: string | null;
  scheduled_minutes: number;
  synced_at: string;
};

type Amendment = {
  id: number;
  driver_id: string;
  reservation_id: string;
  work_date: string;
  corrected_in: string;
  corrected_out: string;
  reason: string;
  evidence: string;
  original_in: string | null;
  original_out: string | null;
  amended_at: string;
  amended_by: string;
};

type Evidence = {
  driver_id: string;
  work_date: string;
  last_event: string | null;
  route_codes: string[] | null;
};

type Delivery = {
  driver_id: string;
  work_date: string;
  last_delivery: string | null;
  route_codes: string[] | null;
};

type Suggestion = {
  time: string;
  source: 'Last delivery' | 'Last route event';
  routes: string[];
};

const key = (r: Work | Amendment) =>
  JSON.stringify([
    r.driver_id,
    r.work_date,
    r.reservation_id
  ]);

const dayKey = (r: {
  driver_id: string;
  work_date: string;
}) =>
  JSON.stringify([r.driver_id, r.work_date]);

const local = (s: string | null) =>
  s
    ? new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Europe/London',
        dateStyle: 'short',
        timeStyle: 'short'
      }).format(new Date(s)).replace(' ', 'T')
    : '';

const dateUK = (s: string) =>
  s.split('-').reverse().join('/');

const timeUK = (s: string | null, d: string) => {
  const t = local(s);

  return t
    ? t.slice(0, 10) === d
      ? t.slice(11)
      : dateUK(t.slice(0, 10)) + ' ' + t.slice(11)
    : '—';
};

const today = () =>
  local(new Date().toISOString()).slice(0, 10);

function utc(s: string) {
  const base = Date.parse(s + 'Z');

  if (!Number.isFinite(base)) {
    throw Error('Enter a valid date and time.');
  }

  const matches = [base, base - 3600000].filter(
    t => local(new Date(t).toISOString()) === s
  );

  if (matches.length !== 1) {
    throw Error('Invalid or ambiguous UK local time.');
  }

  return new Date(matches[0]).toISOString();
}

function duration(
  start: string | null,
  finish: string | null
) {
  if (!start || !finish) return '—';

  const minutes = Math.round(
    (Date.parse(finish) - Date.parse(start)) / 60000
  );

  if (!Number.isFinite(minutes) || minutes < 0) {
    return '—';
  }

  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
