import { route } from './desk.mjs'
import { database } from '../service.mjs'

export default function callback(req, res) {
  req.query.action = 'callback'
  return route(req, res, database)
}
