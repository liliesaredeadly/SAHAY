import {expect,it} from 'vitest';
import {nearbyPostal,searchPostal} from '../domains/locations/postal';
import {districtMatches} from '../domains/locations/places';

it('searches localities and full PIN codes, including state or district qualifiers',()=>{
  expect(searchPostal('700001')).toContainEqual(expect.objectContaining({name:'Radha Bazar',district:'Kolkata',postcode:'700001'}));
  expect(searchPostal('radha bazar kolkata')[0]?.postcode).toBe('700001');
  expect(searchPostal('7000')).toEqual([]);
  expect(districtMatches('Calcutta')[0]).toMatchObject({district:'Kolkata',state:'West Bengal'});
});
it('returns a nearby postal suggestion only within the coverage radius',()=>{
  expect(nearbyPostal(22.57,88.36)?.district).toBe('Kolkata');
  expect(nearbyPostal(10,70)).toBeNull();
  expect(nearbyPostal(51,1)).toBeNull();
});
