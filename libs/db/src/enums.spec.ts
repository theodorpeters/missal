import {
  ACCESSORY_STATUSES,
  ACCESSORY_TYPES,
  DEVICE_CONDITIONS,
  DEVICE_STATES,
  DEVICE_TYPES,
} from '@missal/domain';
import {
  accessoryStatus,
  accessoryType,
  deviceCondition,
  deviceStatus,
  deviceType,
} from './schema';

/** Die Domäne kennt die Werte ohne Datenbank; beide Listen müssen gleich bleiben. */
describe('Enums in Datenbank und Domäne', () => {
  it.each([
    ['device_type', deviceType.enumValues, DEVICE_TYPES],
    ['device_status', deviceStatus.enumValues, DEVICE_STATES],
    ['device_condition', deviceCondition.enumValues, DEVICE_CONDITIONS],
    ['accessory_type', accessoryType.enumValues, ACCESSORY_TYPES],
    ['accessory_status', accessoryStatus.enumValues, ACCESSORY_STATUSES],
  ])('%s', (_name, db, domain) => {
    expect([...db]).toEqual([...domain]);
  });
});
