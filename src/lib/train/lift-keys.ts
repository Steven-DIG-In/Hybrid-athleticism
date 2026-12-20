import { CATALOGUE } from './catalogue'

/** Every lift key of the catalogue's lifting programs, in the order first seen. */
export function liftKeysOfCatalogue(): string[] {
    const keys = new Set<string>()
    for (const def of CATALOGUE) for (const key of Object.keys(def.lifts)) keys.add(key)
    return [...keys]
}
