import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { constant } from '../constants/constants';
import { ResponseDto } from '../interfaces/customer';

export interface VoiceInterpretRequest {
  transcript: string;
  fieldLabel: string;
  currentValue: string;
  state: string;
  language: string;
}

@Injectable({
  providedIn: 'root'
})
export class VoiceAiService {
  private readonly baseUrl: string;

  constructor(private http: HttpClient, private constants: constant) {
    this.baseUrl = `${this.constants.Url}voice/`;
  }

  private getAuthHeaders(): HttpHeaders {
    const token = localStorage.getItem('token') || '';
    return new HttpHeaders({
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    });
  }

  getStatus(): Observable<ResponseDto> {
    return this.http.get<ResponseDto>(`${this.baseUrl}status`, {
      headers: this.getAuthHeaders()
    });
  }

  interpret(payload: VoiceInterpretRequest): Observable<ResponseDto> {
    return this.http.post<ResponseDto>(`${this.baseUrl}interpret`, payload, {
      headers: this.getAuthHeaders()
    });
  }

  transcribe(audioBlob: Blob, fieldLabel = ''): Observable<ResponseDto> {
    const token = localStorage.getItem('token') || '';
    const formData = new FormData();
    const ext = audioBlob.type.includes('wav')
      ? 'wav'
      : audioBlob.type.includes('ogg')
        ? 'ogg'
        : audioBlob.type.includes('mp4')
          ? 'm4a'
          : 'webm';
    formData.append('audio', audioBlob, `measurement.${ext}`);
    formData.append('fieldLabel', fieldLabel);

    return this.http.post<ResponseDto>(`${this.baseUrl}transcribe`, formData, {
      headers: new HttpHeaders({
        'Authorization': `Bearer ${token}`
      })
    });
  }
}
