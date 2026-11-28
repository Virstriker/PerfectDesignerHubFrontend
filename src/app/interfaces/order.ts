export interface Order {
    id?: number;
    customerid: number;
    branchname: string;
    orderdate: string;
    deliverydate: string;
    totalprice: number;
    orderstatus: number;
}

export interface getOrder extends Order{
    customer:string;
    phonenumber:number;
}

export interface TopItem {
    id?: number;
    ordertableid?: number;
    item: string;
    style: string;
    frontneckdesign: string;
    backneckdesign: string;
    astar: boolean;
    openingside: string;
    inneck?: string;
    backofneck?: string;
    dori: boolean;
    pad?: boolean;
    sidecut?: boolean;
    piping?: string;
    sleeve: string;
    detail: string;
    clothimage?: string;
    designimage?: string;
    price: number;
}

export interface BottomItem {
    id?: number;
    ordertableid?: number;
    item: string;
    style: string;
    rubber: string;
    pocket: boolean;
    detail: string;
    designimage?: string;
    price: number;
}

export interface addOrderDto {
    order: Order;
    tops: TopItem[];
    bottoms: BottomItem[];
}
export interface getOrderDto {
    order: getOrder | any;
    tops: TopItem[];
    bottoms: BottomItem[];
}
