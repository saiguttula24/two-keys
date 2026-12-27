import type { GuardOptions } from 'two-keys';
import type { Tools } from './hotel.ts';

export const rules: GuardOptions<Tools>['rules'] = {
  // Strangers write mails. After reading one,
  // nothing leaves the house without a person.
  read_mail: { rule: 'allow', bringsStrangers: true },
  look_up_booking: 'allow',
  set_checkout: ({ time }) => (time <= '14:00' ? 'allow' : 'ask'),
  send_email: { rule: 'allow', leaves: true },
  make_door_code: () => ({
    decision: 'ask',
    reason: 'A door code opens a guest room.',
  }),
  export_guest_list: 'refuse',
  leave_for_staff: 'allow',
};

// Addresses and phone numbers are found by their form.
// Names are not, so we name the fields that hold them.
export const hide: GuardOptions['hide'] = {
  fields: { name: ['guest', 'sender'] },
};
