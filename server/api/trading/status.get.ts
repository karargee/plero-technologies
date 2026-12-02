import { route } from '../../trading/handler.js'
import { aiStatus } from '../../trading/limits.js'

export default route((event: any) => aiStatus(event))
