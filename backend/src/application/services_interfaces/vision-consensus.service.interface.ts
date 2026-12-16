import type { VisionImage } from '../../infrastructure/clients_interfaces/vision-provider.interface';
import type { ScanReadingResult } from '../dto/ticket-reading.dto';

/** Reads a ticket photo with several free vision models and decides what can be trusted. */
export interface IVisionConsensusService {
  read(image: VisionImage, now: Date): Promise<ScanReadingResult>;
}
