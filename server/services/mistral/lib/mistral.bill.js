// JSON schema of what Mistral OCR extracts from an electricity bill, to
// prefill an energy contract (docs/specs/energy-contracts.md). Every field
// is nullable: a bill that does not show a value must not get an invented
// one — the user reviews the prefilled form before saving anything.
const ELECTRICITY_BILL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'supplier',
    'offer_name',
    'meter_id',
    'subscribed_power_kva',
    'tariff_option',
    'currency',
    'subscription_price_per_month',
    'base_price_per_kwh',
    'peak_price_per_kwh',
    'off_peak_price_per_kwh',
    'off_peak_hours',
    'tempo_prices',
    'billing_period_start',
    'billing_period_end',
  ],
  properties: {
    supplier: { type: ['string', 'null'], description: 'Electricity supplier name' },
    offer_name: { type: ['string', 'null'], description: 'Commercial name of the offer' },
    meter_id: { type: ['string', 'null'], description: 'Delivery point / meter id (PRM, PDL, EAN)' },
    subscribed_power_kva: { type: ['number', 'null'] },
    tariff_option: {
      type: ['string', 'null'],
      enum: ['base', 'peak-off-peak', 'tempo', 'other', null],
    },
    currency: { type: ['string', 'null'], description: 'ISO 4217 code' },
    subscription_price_per_month: { type: ['number', 'null'], description: 'Fixed price per month, taxes included' },
    base_price_per_kwh: { type: ['number', 'null'], description: 'Single kWh price, taxes included' },
    peak_price_per_kwh: { type: ['number', 'null'] },
    off_peak_price_per_kwh: { type: ['number', 'null'] },
    off_peak_hours: {
      type: ['array', 'null'],
      description: 'Off-peak time ranges, e.g. 22:00-06:00',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['start', 'end'],
        properties: { start: { type: 'string' }, end: { type: 'string' } },
      },
    },
    tempo_prices: {
      type: ['object', 'null'],
      additionalProperties: false,
      required: ['blue_peak', 'blue_off_peak', 'white_peak', 'white_off_peak', 'red_peak', 'red_off_peak'],
      properties: {
        blue_peak: { type: ['number', 'null'] },
        blue_off_peak: { type: ['number', 'null'] },
        white_peak: { type: ['number', 'null'] },
        white_off_peak: { type: ['number', 'null'] },
        red_peak: { type: ['number', 'null'] },
        red_off_peak: { type: ['number', 'null'] },
      },
    },
    billing_period_start: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
    billing_period_end: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
  },
};

const ELECTRICITY_BILL_PROMPT =
  'Extract the electricity contract details shown on this bill. Prices are per kWh and per month, taxes included, ' +
  'as decimal numbers in the bill currency. Use null for anything the bill does not state explicitly.';

module.exports = {
  ELECTRICITY_BILL_SCHEMA,
  ELECTRICITY_BILL_PROMPT,
};
