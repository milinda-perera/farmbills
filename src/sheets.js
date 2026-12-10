// The browser never talks to Google or holds any key: it downloads the encrypted snapshot and decrypts it.
import { decryptJSON } from './vault'

export async function loadData(passphrase) {
  const res = await fetch(`${import.meta.env.BASE_URL}data.enc.json?t=${Date.now()}`)
  if (!res.ok) throw new Error('Data file not found. Run the "Deploy" workflow, or locally: npm run data')
  return decryptJSON(await res.json(), passphrase)
}
