declare module 'qz-tray' {
  export interface ConfiguracaoImpressao {
    encoding?: string;
    forceRaw?: boolean;
  }

  export interface DadosRaw {
    type: 'raw';
    format: 'command';
    flavor: 'plain';
    data: string;
  }

  export interface Qz {
    websocket: {
      isActive(): boolean;
      connect(): Promise<void>;
      disconnect(): Promise<void>;
    };
    security: {
      setCertificatePromise(
        handler: (resolve: (certificado: string) => void, reject: (motivo?: unknown) => void) => void,
      ): void;
      setSignaturePromise(
        factory: (dados: string) => (resolve: (assinatura?: string) => void, reject: (motivo?: unknown) => void) => void,
      ): void;
      setSignatureAlgorithm(algoritmo: 'SHA1' | 'SHA256' | 'SHA512'): void;
    };
    api: {
      setPromiseType(criar: (resolver: (resolve: (valor?: unknown) => void, reject: (motivo?: unknown) => void) => void) => Promise<unknown>): void;
    };
    printers: {
      find(consulta?: string): Promise<string | string[]>;
      details(): Promise<unknown>;
    };
    configs: {
      create(impressora: string, opcoes?: ConfiguracaoImpressao): object;
    };
    print(config: object, dados: DadosRaw[]): Promise<void>;
  }

  const qz: Qz;
  export default qz;
}
